import { MemoryRouter, Route, Routes } from 'react-router';

import { StartScreen } from './screens/StartScreen.js';
import './App.css';

export function App({ initialRoute = '/' }: { initialRoute?: string }) {
  return (
    <MemoryRouter initialEntries={[initialRoute]}>
      <Routes>
        <Route path="/" element={<StartScreen />} />
        <Route path="*" element={<StartScreen />} />
      </Routes>
    </MemoryRouter>
  );
}
