import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { initializePWAIcon } from "./lib/pwaIcon";
import { initTheme } from "./lib/theme";

// Initialize custom PWA icon if one was saved
initializePWAIcon();
// Apply saved theme + accent before render
initTheme();

createRoot(document.getElementById("root")!).render(<App />);
