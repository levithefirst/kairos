import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../../src/index.css";
import { BreakIt } from "./BreakIt";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BreakIt />
  </StrictMode>,
);
