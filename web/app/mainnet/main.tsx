import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../../src/index.css";
import { Mainnet } from "./Mainnet";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Mainnet />
  </StrictMode>,
);
