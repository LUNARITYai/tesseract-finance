//! Money: [`Amount`] is a positive decimal with at most two places that fits `numeric(12, 2)`.
//! A request sends it as a JSON number or string; a response always carries a two-place string
//! (`"25.00"`). Never a float.

use std::{fmt, str::FromStr};

use rust_decimal::Decimal;
use serde::{
    Deserialize, Deserializer, Serialize, Serializer,
    de::{self, Visitor},
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Amount(Decimal);

impl Amount {
    pub fn value(self) -> Decimal {
        self.0
    }

    /// Reads a decimal from the database: two places, whatever its scale.
    pub fn from_db(value: Decimal) -> Self {
        let mut value = value;
        value.rescale(2);
        Self(value)
    }

    /// `text` is a plain decimal (`25`, `25.5`, `25.100`): positive, at most two places once
    /// trailing zeros are dropped, below `10^10`.
    fn parse(text: &str) -> Result<Self, String> {
        let value = Decimal::from_str(text).map_err(|_| format!("`{text}` is not a decimal"))?;
        let mut value = value.normalize();
        if value <= Decimal::ZERO {
            return Err("amount must be greater than 0".into());
        }
        if value.scale() > 2 {
            return Err("amount must have at most 2 decimal places".into());
        }
        value.rescale(2);
        if value >= Decimal::from(10_000_000_000_u64) {
            return Err("amount must be below 10000000000".into());
        }
        Ok(Self(value))
    }
}

impl Serialize for Amount {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(&self.0)
    }
}

impl<'de> Deserialize<'de> for Amount {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct AmountVisitor;

        impl Visitor<'_> for AmountVisitor {
            type Value = Amount;

            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                f.write_str("a number or a string")
            }

            fn visit_str<E: de::Error>(self, text: &str) -> Result<Amount, E> {
                Amount::parse(text).map_err(E::custom)
            }

            fn visit_i64<E: de::Error>(self, n: i64) -> Result<Amount, E> {
                Amount::parse(&n.to_string()).map_err(E::custom)
            }

            fn visit_u64<E: de::Error>(self, n: u64) -> Result<Amount, E> {
                Amount::parse(&n.to_string()).map_err(E::custom)
            }

            fn visit_f64<E: de::Error>(self, n: f64) -> Result<Amount, E> {
                // The shortest text that reads back as this float: `0.07`, not `0.0700000000000000066`.
                if !n.is_finite() {
                    return Err(E::custom("amount must be finite"));
                }
                Amount::parse(&n.to_string()).map_err(E::custom)
            }
        }

        deserializer.deserialize_any(AmountVisitor)
    }
}
