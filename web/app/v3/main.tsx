import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../../src/index.css";
import { V3 } from "./V3";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <V3 />
  </StrictMode>,
);
