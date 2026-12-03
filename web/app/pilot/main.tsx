import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../../src/index.css";
import { Pilot } from "./Pilot";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Pilot />
  </StrictMode>,
);
