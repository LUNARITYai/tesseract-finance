# TesseractFinance

Personal expense tracking: a user records what they spent, by hand or from a photo of a receipt.

## Language

**Expense**:
A purchase the user has made: an amount in one currency on a calendar date.
_Avoid_: Transaction, payment, spending

**Planned expense**:
An Expense the user intends to make but has not made yet. Its date may be in the future. It becomes an ordinary Expense when the same record is realized, not when a new one is created, and it is left out of totals unless explicitly asked for.
_Avoid_: Budget item, wishlist item, future expense

**Category**:
The single classification of what kind of spending an Expense is. An Expense has zero or one Category, and totals are grouped by Category.
_Avoid_: Type, group, bucket

**Global category**:
A Category provided by the system, shared by all users and read-only to them.
_Avoid_: Default category, system category

**Tag**:
A free-form label a user attaches to Expenses across Categories, such as a trip or a project. An Expense can have many Tags, and Tags never partition totals.
_Avoid_: Label, keyword
