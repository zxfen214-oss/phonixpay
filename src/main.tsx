import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { initializePWAIcon } from "./lib/pwaIcon";

// Initialize custom PWA icon if one was saved
initializePWAIcon();

createRoot(document.getElementById("root")!).render(<App />);
