"use client";

import VideoPlayer from "./VideoPlayer";
import ImageElement from "./ImageElement";
import { chatPetsChannel, chatPetsSrc } from "@/lib/chatpets";
import SoundPlayer from "./SoundPlayer";

export type RElement = {
  id: number;
  kind: "text" | "image" | "video" | "widget";
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  zIndex: number;
  opacity: number;
  locked: boolean;
  hidden: boolean;
  clip: string | null;
  props: Record<string, any>;
};

/**
 * Renders one element. Shared by the OBS browser source and the editor canvas,
 * so what you drag around is the same code that goes on stream.
 */
export function ElementView({ el, editing = false }: { el: RElement; editing?: boolean }) {
  const p = el.props ?? {};

  if (el.kind === "text") {
    return (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent:
            p.align === "center" ? "center" : p.align === "right" ? "flex-end" : "flex-start",
          color: p.color ?? "#fff",
          fontSize: `${p.fontSize ?? 64}px`,
          fontFamily: p.fontFamily ?? "system-ui, sans-serif",
          fontWeight: p.weight ?? 700,
          lineHeight: 1.15,
          textAlign: p.align ?? "left",
          textShadow: p.shadow ? "0 2px 6px rgba(0,0,0,0.75)" : "none",
          whiteSpace: "pre-wrap",
          wordBreak: "break-word",
          overflow: "hidden",
        }}
      >
        {p.text ?? ""}
      </div>
    );
  }

  if (el.kind === "image") {
    // A pasted link is often a page about the image rather than the image; see
    // lib/imagesrc, and components/ImageElement for what happens when it is.
    return <ImageElement props={p} editing={editing} />;
  }

  if (el.kind === "video") {
    if (!p.url) return <Placeholder label="Video — set a URL" editing={editing} />;
    // Media file or embedded player, plus the transport that lets either be
    // paused from the editor — see components/VideoPlayer.
    return <VideoPlayer props={p} editing={editing} />;
  }

  // widget
  const mode = p.mode ?? "html";
  if (mode === "sound") return <SoundPlayer props={p} editing={editing} />;
  if (mode === "chatpets") {
    // Our own page, reading Twitch chat itself (see lib/chatpets). It needs
    // scripts and a websocket, nothing of this origin's. The editor gets
    // made-up chatters too, so there's something to place.
    const frame = (
      <iframe
        src={chatPetsSrc(p, editing)}
        sandbox="allow-scripts"
        style={{ width: "100%", height: "100%", border: 0, display: "block", background: "transparent" }}
      />
    );
    if (!editing) return frame;
    // The frame itself is transparent and empty until someone chats, so in the
    // editor the box is drawn: where it is, what it is, and the line the pets
    // walk along. None of this goes on stream.
    return (
      <div style={{ position: "relative", width: "100%", height: "100%" }}>
        {frame}
        <div
          style={{
            position: "absolute", inset: 0, pointerEvents: "none",
            border: "2px dashed rgba(255,143,190,0.85)", borderRadius: 6,
            background: "rgba(255,143,190,0.08)",
          }}
        />
        <div
          style={{
            position: "absolute", left: 0, right: 0, bottom: 0, height: 3, pointerEvents: "none",
            background: "rgba(255,143,190,0.85)",
          }}
        />
        <div
          style={{
            position: "absolute", top: 6, right: 6, pointerEvents: "none",
            background: "#ff8fbe", color: "#2a0d1a", borderRadius: 4, padding: "3px 8px",
            font: "700 14px/1.2 system-ui, sans-serif", whiteSpace: "nowrap",
          }}
        >
          🐾 Chat pets · #{chatPetsChannel(p.channel) || "no channel"}
        </div>
      </div>
    );
  }
  if (mode === "url") {
    if (!p.url) return <Placeholder label="Widget — set a URL" editing={editing} />;
    return (
      <iframe
        src={p.url}
        // Remote page, so its own origin applies — allow-same-origin here does
        // not hand it anything of ours.
        sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
        style={{ width: "100%", height: "100%", border: 0, display: "block" }}
        allow="autoplay; encrypted-media"
      />
    );
  }

  if (!p.html) return <Placeholder label="Widget — add some HTML" editing={editing} />;
  return (
    <iframe
      srcDoc={p.html}
      // NO allow-same-origin: this is arbitrary HTML/JS the user pasted, and it
      // is served from our own origin. Without that token the frame gets an
      // opaque origin and cannot reach the session cookie or the parent DOM.
      sandbox="allow-scripts"
      style={{ width: "100%", height: "100%", border: 0, display: "block", background: "transparent" }}
      allow="autoplay; encrypted-media"
    />
  );
}

function Placeholder({ label, editing }: { label: string; editing: boolean }) {
  // Never draw placeholder chrome on the live overlay — an unconfigured element
  // should be invisible on stream, not a labelled box.
  if (!editing) return null;
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        border: "1px dashed rgba(255,255,255,0.35)",
        borderRadius: 6,
        color: "rgba(255,255,255,0.55)",
        fontSize: 14,
        fontFamily: "system-ui, sans-serif",
        textAlign: "center",
        padding: 8,
      }}
    >
      {label}
    </div>
  );
}

/** Absolute-positioned wrapper carrying the transform. */
export function ElementBox({
  el,
  editing = false,
  selected = false,
  managed = false,
  placed,
  nodeRef,
  onPointerDown,
  children,
}: {
  el: RElement;
  editing?: boolean;
  selected?: boolean;
  /**
   * Hand transform, size and opacity over to the caller, which drives them
   * frame by frame from the motion buffer (see sceneMotion.ts). React must not
   * also set them: a property React never sets is one it never clears on a
   * re-render, which is what lets the two coexist on the same node.
   */
  managed?: boolean;
  /**
   * With `managed`: where the element was when this node was first rendered,
   * written into the server-rendered HTML. Without it the page shows every
   * element unsized at the canvas origin until the scripts load and the frame
   * loop takes over — on a slow connection, seconds of emotes and images at
   * their natural size piled up in the corner of the stream. The caller must
   * pass the same values on every render, so React writes them once and never
   * again, and never fights the frame loop for them.
   */
  placed?: { x: number; y: number; w: number; h: number; rot: number; op: number };
  nodeRef?: (node: HTMLElement | null) => void;
  onPointerDown?: (e: React.PointerEvent) => void;
  children?: React.ReactNode;
}) {
  if (el.hidden && !editing) return null;

  const style: React.CSSProperties = {
    position: "absolute",
    // Position lives in `transform`, not left/top: the compositor can move a
    // transformed layer without re-running layout or paint. Animating left/top
    // instead forces a full layout pass every frame.
    left: 0,
    top: 0,
    transformOrigin: "center center",
    zIndex: el.zIndex,
    clipPath: el.clip || undefined,
    outline: selected ? "2px solid #66c0f4" : undefined,
    outlineOffset: 1,
    cursor: editing ? (el.locked ? "not-allowed" : "move") : undefined,
    // Widgets and videos would otherwise swallow the drag gesture.
    pointerEvents: editing ? "auto" : "none",
  };

  if (!managed) {
    style.width = el.w;
    style.height = el.h;
    style.transform = `translate3d(${el.x}px, ${el.y}px, 0) rotate(${el.rotation}deg)`;
    style.opacity = el.hidden ? (editing ? 0.25 : 0) : el.opacity;
  } else if (placed) {
    style.width = `${placed.w.toFixed(2)}px`;
    style.height = `${placed.h.toFixed(2)}px`;
    style.transform = `translate3d(${placed.x.toFixed(2)}px, ${placed.y.toFixed(2)}px, 0) rotate(${placed.rot.toFixed(3)}deg)`;
    style.opacity = placed.op.toFixed(3);
  }

  return (
    <div ref={nodeRef} data-element-id={el.id} onPointerDown={onPointerDown} style={style}>
      <div style={{ width: "100%", height: "100%", pointerEvents: editing ? "none" : "auto" }}>
        <ElementView el={el} editing={editing} />
      </div>
      {children}
    </div>
  );
}

/** The whole scene, scaled to fit whatever box it's given. */
export default function SceneRenderer({
  elements,
  canvasW,
  canvasH,
  scale = 1,
}: {
  elements: RElement[];
  canvasW: number;
  canvasH: number;
  scale?: number;
}) {
  return (
    <div
      style={{
        position: "relative",
        width: canvasW,
        height: canvasH,
        transform: `scale(${scale})`,
        transformOrigin: "top left",
        overflow: "hidden",
      }}
    >
      {elements.map((el) => (
        <ElementBox key={el.id} el={el} />
      ))}
    </div>
  );
}
