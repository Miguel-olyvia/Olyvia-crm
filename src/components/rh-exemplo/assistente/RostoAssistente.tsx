/**
 * O rosto do Assistente do RH: o mesmo desenho do Analista do CG (`maquete.js`, `AN_CARA`), em React. O gradiente é o
 * `--gradient-primary` da app (violeta → rosa). `estado` muda só a boca: sorri, pensa (três pontos) ou fala.
 */
import { useId } from "react";

export type EstadoRosto = "sorri" | "pensa";

export function RostoAssistente({ estado = "sorri", className }: { estado?: EstadoRosto; className?: string }) {
  const id = useId().replace(/:/g, "");
  const grad = `rh-assist-grad-${id}`;
  return (
    <svg viewBox="0 0 64 64" focusable="false" aria-hidden="true" className={className} data-estado={estado}>
      <defs>
        <linearGradient id={grad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="hsl(262 83% 58%)" />
          <stop offset="1" stopColor="hsl(340 82% 52%)" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="30" fill={`url(#${grad})`} />
      <ellipse cx="23" cy="15.5" rx="13" ry="6.5" fill="#fff" opacity=".2" transform="rotate(-24 23 15.5)" />
      <ellipse cx="15.5" cy="39.5" rx="4.4" ry="2.7" fill="hsl(340 95% 82%)" opacity=".5" />
      <ellipse cx="48.5" cy="39.5" rx="4.4" ry="2.7" fill="hsl(340 95% 82%)" opacity=".5" />
      <g fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round">
        <path d="M18.5 19.8q4.6-3.2 9.2-.6" />
        <path d="M36.3 19.2q4.6-2.6 9.2.6" />
      </g>
      <ellipse cx="24" cy="29" rx="4.6" ry="5.8" fill="#fff" />
      <ellipse cx="40" cy="29" rx="4.6" ry="5.8" fill="#fff" />
      <g fill="hsl(262 62% 20%)">
        <circle cx="24" cy="29.6" r="2.7" />
        <circle cx="40" cy="29.6" r="2.7" />
        <circle cx="25" cy="28.4" r=".9" fill="#fff" />
        <circle cx="41" cy="28.4" r=".9" fill="#fff" />
      </g>
      {estado === "pensa" ? (
        <g fill="#fff" className="motion-safe:animate-pulse">
          <circle cx="26" cy="43" r="1.9" />
          <circle cx="32" cy="43" r="1.9" />
          <circle cx="38" cy="43" r="1.9" />
        </g>
      ) : (
        <path d="M25.5 40.5q6.5 5.6 13 0" fill="none" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" />
      )}
    </svg>
  );
}
