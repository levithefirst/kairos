import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import { ValuePage } from "./ValuePage";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ValuePage />
  </StrictMode>,
);
