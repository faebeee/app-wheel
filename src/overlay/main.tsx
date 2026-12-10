import { MotionConfig, preloadFeatures } from "motion/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Overlay } from "./Overlay";
import "./overlay.css";

// Load animation features now, so the first opening of the wheel isn't missed.
preloadFeatures();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <Overlay />
    </MotionConfig>
  </StrictMode>,
);
