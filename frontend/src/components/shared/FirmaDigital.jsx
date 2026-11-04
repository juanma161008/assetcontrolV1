import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import SignaturePad from "signature_pad";
import "../../styles/firma.css";

export default function FirmaDigital({ value, onChange, disabled, label }) {
  const canvasRef = useRef(null);
  const padRef = useRef(null);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const lastEmittedRef = useRef(value);
  const [hasDrawn, setHasDrawn] = useState(Boolean(value));

  useEffect(() => {
    valueRef.current = value;
    onChangeRef.current = onChange;
  }, [value, onChange]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const pad = new SignaturePad(canvas, {
      minWidth: 1.35,
      maxWidth: 4.5,
      velocityFilterWeight: 0.82,
      minDistance: 0.5,
      throttle: 0,
      dotSize: 2.1,
      penColor: "#111827",
      backgroundColor: "rgba(255,255,255,0)"
    });
    padRef.current = pad;

    const syncCanvasSize = (preserve = true) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const ratio = Math.max(globalThis.devicePixelRatio || 1, 1);
      const savedSignature = preserve && !pad.isEmpty()
        ? pad.toDataURL("image/png")
        : valueRef.current;

      canvas.width = Math.round(rect.width * ratio);
      canvas.height = Math.round(rect.height * ratio);
      const context = canvas.getContext("2d");
      if (!context) return;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      pad.clear();

      if (savedSignature) {
        pad.fromDataURL(savedSignature, { ratio, width: rect.width, height: rect.height })
          .catch(() => {
            // Una firma anterior inválida no debe bloquear la captura de una nueva.
          });
      }
    };

    const handleEndStroke = () => {
      if (pad.isEmpty()) return;
      const signature = pad.toDataURL("image/png");
      lastEmittedRef.current = signature;
      setHasDrawn(true);
      onChangeRef.current(signature);
    };

    pad.addEventListener("endStroke", handleEndStroke);
    syncCanvasSize(false);

    const resizeObserver = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => syncCanvasSize())
      : null;
    resizeObserver?.observe(canvas);
    globalThis.addEventListener("resize", syncCanvasSize);

    return () => {
      resizeObserver?.disconnect();
      globalThis.removeEventListener("resize", syncCanvasSize);
      pad.removeEventListener("endStroke", handleEndStroke);
      pad.off();
      padRef.current = null;
    };
  }, []);

  useEffect(() => {
    const pad = padRef.current;
    if (!pad || value === lastEmittedRef.current) return;

    lastEmittedRef.current = value;
    pad.clear();
    const frameId = globalThis.requestAnimationFrame(() => setHasDrawn(Boolean(value)));
    if (value) {
      pad.fromDataURL(value).catch(() => {
        globalThis.requestAnimationFrame(() => setHasDrawn(false));
      });
    }
    return () => globalThis.cancelAnimationFrame(frameId);
  }, [value]);

  useEffect(() => {
    const pad = padRef.current;
    if (!pad) return;
    if (disabled) pad.off();
    else pad.on();
  }, [disabled]);

  const clearSignature = () => {
    padRef.current?.clear();
    lastEmittedRef.current = "";
    setHasDrawn(false);
    onChangeRef.current("");
  };

  return (
    <div className="firma-container">
      {label && <label className="firma-label">{label}</label>}

      <div className="firma-canvas-wrapper">
        <canvas
          ref={canvasRef}
          className="firma-canvas"
          aria-label={label || "Campo para firma"}
          aria-disabled={disabled}
        />

        <div className="firma-controls">
          <button
            type="button"
            className="btn-limpiar"
            onClick={clearSignature}
            disabled={disabled || (!hasDrawn && !value)}
          >
            LIMPIAR FIRMA
          </button>
          <span className="firma-instructions">FIRMA EN EL RECUADRO</span>
        </div>
      </div>
    </div>
  );
}

FirmaDigital.propTypes = {
  value: PropTypes.string,
  onChange: PropTypes.func.isRequired,
  disabled: PropTypes.bool,
  label: PropTypes.string
};

FirmaDigital.defaultProps = {
  value: "",
  disabled: false,
  label: ""
};
