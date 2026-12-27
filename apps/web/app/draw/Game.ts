import { Tool } from "@/components/Toolbar";
import { toShape } from "./http";
import {
  BG_FILLS,
  CANVAS_STORAGE_KEY,
  DEFAULT_BG_FILL,
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SIZE,
  DEFAULT_SLOPPINESS,
  DEFAULT_STROKE_COLOUR,
  DEFAULT_STROKE_EDGE,
  DEFAULT_STROKE_STYLE,
  DEFAULT_STROKE_WIDTH,
  DEFAULT_TEXT_ALIGN,
  ERASER_DIM_OPACITY,
  ERASER_TOLERANCE,
  FONT_FAMILIES,
  FontFamily,
  HANDLE_SCREEN_SIZE,
  HIT_TEST_PADDING,
  DOUBLE_TAP_DISTANCE,
  DOUBLE_TAP_MS,
  TOUCH_HANDLE_SIZE,
  TOUCH_HIT_PADDING,
  TOUCH_ROTATE_RADIUS,
  TOUCH_TAP_SLOP,
  LINE_HEIGHT,
  TEXT_CARET_ROOM,
  MAX_ZOOM,
  MIN_ZOOM,
  OutgoingMessage,
  PanelState,
  ROTATE_HANDLE_OFFSET,
  SELECTION_COLOR,
  SELECTION_PADDING,
  Sloppiness,
  SLOPPINESS_ROUGHNESS,
  STANDALONE_ROOM_ID,
  StoredShapeRow,
  StrokeEdge,
  StrokeStyle,
  TextAlign,
  VIEWPORT_SECRET_KEY,
  PreviewMessage,
  PREVIEW_THROTTLE_MS,
  DRAW_TOOLS,
  PREVIEW_STALE_MS,
  CURSOR_THROTTLE_MS,
  CURSOR_NAME_MAX,
  RemoteCursor,
} from "@/types/types";
import { getUserColour } from "./userColour";
import { SelectionLogic, type HandleName } from "./SelectionLogic";
import { EraserLogic } from "./EraserLogic";
import { WS_URL } from "@/config";
import { MessageQueue } from "./MessageQueue";
import rough from "roughjs";
import { RoughCanvas } from "roughjs/bin/canvas";
import { Options } from "roughjs/bin/core";

export type Shape = { id: string; rotation: number; strokeColour: string } & (
  | {
      type: "rect";
      x: number;
      y: number;
      width: number;
      height: number;
      strokeWidth: number;
      strokeStyle: StrokeStyle;
      strokeEdge: StrokeEdge;
      bgFill: string;
      sloppiness: Sloppiness;
      seed: number;
    }
  | {
      type: "circle";
      x: number;
      y: number;
      radiusX: number;
      radiusY: number;
      strokeWidth: number;
      strokeStyle: StrokeStyle;
      bgFill: string;
      strokeEdge: StrokeEdge;
      sloppiness: Sloppiness;
      seed: number;
    }
  | {
      type: "pencil";
      points: {
        x: number;
        y: number;
      }[];
      strokeWidth: number;
      strokeStyle: StrokeStyle;
      bgFill: string;
    }
  | {
      type: "line";
      startX: number;
      startY: number;
      endX: number;
      endY: number;
      strokeWidth: number;
      strokeStyle: StrokeStyle;
      sloppiness: Sloppiness;
      seed: number;
    }
  | {
      type: "triangle";
      x: number;
      y: number;
      side: number; // side of equilatral triangle
      strokeWidth: number;
      strokeStyle: StrokeStyle;
      bgFill: string;
      strokeEdge: StrokeEdge;
      sloppiness: Sloppiness;
      seed: number;
    }
  | {
      type: "diamond";
      x: number;
      y: number;
      width: number;
      height: number;
      strokeWidth: number;
      strokeStyle: StrokeStyle;
      bgFill: string;
      strokeEdge: StrokeEdge;
      sloppiness: Sloppiness;
      seed: number;
    }
  | {
      type: "arrow";
      x: number;
      y: number;
      toX: number;
      toY: number;
      strokeWidth: number;
      strokeStyle: StrokeStyle;
      sloppiness: Sloppiness;
      seed: number;
    }
  | {
      type: "text";
      x: number;
      y: number;
      text: string;
      fontSize: number;
      fontFamily: FontFamily;
      textAlign: TextAlign;
      width: number;
      height: number;
    }
);

const KNOWN_SHAPE_TYPES = new Set<Shape["type"]>([
  "rect",
  "circle",
  "pencil",
  "line",
  "triangle",
  "diamond",
  "arrow",
  "text",
]);

export type TextShape = Extract<Shape, { type: "text" }>;

export type RoughShape = Extract<
  Shape,
  { type: "rect" | "circle" | "line" | "triangle" | "diamond" | "arrow" }
>;
const ROUGH_TYPES = new Set<Shape["type"]>([
  "rect",
  "circle",
  "line",
  "triangle",
  "diamond",
  "arrow",
]);

function isRoughShape(s: Shape): s is RoughShape {
  return ROUGH_TYPES.has(s.type);
}
// Guards against legacy/malformed rows from the backend (e.g. an old, since-removed tool's
// leftover data) or a garbage message from another client — anything not a currently-known shape.
function isKnownShape(shape: unknown): shape is Shape {
  return (
    !!shape &&
    typeof shape === "object" &&
    KNOWN_SHAPE_TYPES.has((shape as { type?: string }).type as Shape["type"])
  );
}

export class Game {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private existingShapes: Shape[];
  private roomId: string;
  private clicked: boolean;
  private startX: number = 0;
  private startY: number = 0;
  private panX: number = 0;
  private panY: number = 0;
  private scale: number = 1;
  private onScaleChangeCallback: (scale: number) => void;
  private saveViewportTimeout: ReturnType<typeof setTimeout> | null = null; // // Holds the pending debounce timer's id, so a new pan/zoom event can cancel the previous scheduled save
  private isStandalone: boolean = false;
  // set once destroy() runs — guards against a torn-down instance (e.g. React Strict Mode's
  // dev-only double-mount) still painting the shared canvas after an in-flight fetch resolves
  private destroyed: boolean = false;
  private selectedTool: Tool = "arrow";
  private selectedShapeIndex: number | null = null;
  private isDraggingShape: boolean = false;
  private activeHandle: HandleName | null = null;
  private resizeAnchor: { x: number; y: number } | null = null;
  private resizeStartBox: {
    x: number;
    y: number;
    width: number;
    height: number;
  } | null = null;
  private resizeRotation: number = 0;
  private currentPencilStroke: { x: number; y: number }[] = [];
  private isRotating: boolean = false;
  private rotationPivot: { x: number; y: number } | null = null;
  private rotationStartAngle: number = 0;
  private shapeRotationAtStart: number = 0;
  private enableTextArea: HTMLTextAreaElement | null = null;

  // ---- touch (see the "Touch" section below) ----
  // "draw" = one finger standing in for the mouse; "pinch" = two fingers moving the camera
  private touchMode: "none" | "draw" | "pinch" = "none";
  private touchMoved = false; // false until the finger travels past TOUCH_TAP_SLOP (still a tap)
  private touchStartPos = { x: 0, y: 0 };
  private pinchLast = { x: 0, y: 0, distance: 0 };
  private lastTap = { x: 0, y: 0, time: 0 };
  // the shape as it was before this finger touched it, put back if a second finger lands
  private touchShapeBefore: Shape | null = null;
  private isTouchInput = false; // true only while a finger press is hit-tested (bigger targets)
  // world-space box of the text being edited (drawn as a live selection box, tldraw-style)
  private editingBox: { x: number; y: number; width: number; height: number } | null = null;
  // commits the open text editor (set by textEditing) — used when the canvas is clicked mid-edit
  private finishTextEditing: (() => void) | null = null;
  private currentFontFamily: FontFamily = DEFAULT_FONT_FAMILY;
  private editingShapeId: string | null = null;
  private onPanelChange?: (state: PanelState | null) => void;
  // tells React to switch the toolbar (after a shape is drawn, the tool goes back to "select")
  private onToolChange?: (tool: Tool) => void;
  private lastPanelKey: string = "";
  private editingFontFamily: FontFamily = DEFAULT_FONT_FAMILY;
  private updateEditorFont: (() => void) | null = null;
  private currentFontSize: number = DEFAULT_FONT_SIZE;
  private editingFontSize: number = DEFAULT_FONT_SIZE;
  private currentTextAlign: TextAlign = DEFAULT_TEXT_ALIGN;
  private editingTextAlign: TextAlign = DEFAULT_TEXT_ALIGN;
  private currentStrokeColour: string = DEFAULT_STROKE_COLOUR;
  private editingStrokeColour: string = DEFAULT_STROKE_COLOUR;
  private currentStrokeWidth: number = DEFAULT_STROKE_WIDTH;
  private currentStrokeStyle: StrokeStyle = DEFAULT_STROKE_STYLE;
  private currentBgFill: string = DEFAULT_BG_FILL;
  private currentStrokeEdge: StrokeEdge = DEFAULT_STROKE_EDGE;
  private eraserMarkedIds: Set<string> = new Set();
  private messageQueue: MessageQueue;
  private isSynced = false;

  private socket: WebSocket | null = null;
  private token: string | null;
  private isConnected = false;
  private onConnectionChange?: (isConnected: boolean) => void;
  private onAuthError?: () => void;
  // share id from the link's #room= part; sent with join_room so the ws-server can let a guest in
  private shareId: string | null = null;
  private onAccessLost?: (reason: "denied" | "revoked") => void;
  // set once the server refuses or revokes access, so onclose doesn't keep reconnecting
  private accessLost = false;

  private roughCanvas: RoughCanvas;
  private currentSloppiness: Sloppiness = DEFAULT_SLOPPINESS;
  private previewSeed: number = rough.newSeed();

  private cleintId: string = crypto.randomUUID();
  private drawingShapeId: string | null = null;
  private pendingPreview: Shape | null = null;
  private previewTimer: ReturnType<typeof setTimeout> | null = null;
  private remotePreviews: Map<string, {shape: Shape; receivedAt: number}> = new Map();
  private previewSweep: ReturnType<typeof setInterval> | null = null;

  private pendingCursor: { x: number; y: number } | null = null; // newest position waiting for the throttle
  private cursorTimer: ReturnType<typeof setTimeout> | null = null;
  private remoteCursors: Map<string, RemoteCursor> = new Map(); // clientId → the other tab's cursor
  private redrawQueued: boolean = false; // a redraw is already booked for the next animation frame

  constructor(
    canvas: HTMLCanvasElement,
    roomId: string | null,
    token: string | null,
    onScaleChangeCallback: (scale: number) => void,
    onPanelChange?: (state: PanelState | null) => void,
    onConnectionChange?: (isConnected: boolean) => void,
    onAuthError?: () => void,
    shareId?: string | null,
    onAccessLost?: (reason: "denied" | "revoked") => void,
    onToolChange?: (tool: Tool) => void
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
    this.roughCanvas = rough.canvas(canvas);
    this.existingShapes = [];
    this.clicked = false;
    this.onScaleChangeCallback = onScaleChangeCallback;
    this.onPanelChange = onPanelChange;
    this.onConnectionChange = onConnectionChange;
    this.onAuthError = onAuthError;
    this.shareId = shareId ?? null;
    this.onAccessLost = onAccessLost;
    this.onToolChange = onToolChange;
    this.isStandalone = roomId === null;
    if (!this.isStandalone) this.previewSweep = setInterval(this.sweepStalePreviews, 1000);
    this.roomId = roomId ?? STANDALONE_ROOM_ID;
    this.token = token;
    this.messageQueue = new MessageQueue(this.roomId); // here it will not use the roomId paramenter intead this.roomId be used
    this.init();
    // this.initHandlers();
    this.initMouseHandlers();
    window.addEventListener("keydown", this.keyDownHandler);
    window.addEventListener("mouseup", this.finishErasing);
    window.addEventListener("resize", this.resizeHandler);
    this.resizeHandler(); // initial size
    this.connectWebSocket();
  }

  destroy() {
    this.destroyed = true;

    if (this.previewSweep !== null) clearInterval(this.previewSweep);
    this.cancelPreview();
    if (this.cursorTimer !== null) clearTimeout(this.cursorTimer);

    const ws = this.socket;
    if (ws) {
      // detach first so a torn-down Game never logs errors or touches state from its old socket
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (ws.readyState === WebSocket.CONNECTING) {
        // closing mid-handshake makes the browser fire "error" (React StrictMode's dev double-mount
        // hits this on every page load) — wait for the handshake to finish, then close cleanly
        ws.addEventListener("open", () => ws.close());
      } else {
        ws.close();
      }
    }
    this.socket = null;

    this.canvas.removeEventListener("mousedown", this.mouseDownHandler);
    this.canvas.removeEventListener("mouseup", this.mouseUpHandler);
    this.canvas.removeEventListener("mousemove", this.mouseMoveHandler);
    this.canvas.removeEventListener("wheel", this.mouseWheelHandler);
    this.canvas.removeEventListener("dblclick", this.dblClickHandler);
    this.canvas.removeEventListener("mouseleave", this.mouseLeaveHandler);
    this.canvas.removeEventListener("touchstart", this.touchStartHandler);
    this.canvas.removeEventListener("touchmove", this.touchMoveHandler);
    this.canvas.removeEventListener("touchend", this.touchEndHandler);
    this.canvas.removeEventListener("touchcancel", this.touchCancelHandler);
    window.removeEventListener("keydown", this.keyDownHandler);
    window.removeEventListener("mouseup", this.finishErasing);
    window.removeEventListener("resize", this.resizeHandler);
  }

  // Delete/Backspace removes the selected shape (and broadcasts the delete); Escape clears the selection.
  keyDownHandler = (e: KeyboardEvent) => {
    if (this.enableTextArea) return;
    // typing in a UI field (e.g. the rooms sidebar's name input) must not delete the selected shape
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable)
    )
      return;
    if (this.selectedTool !== "select" || this.selectedShapeIndex === null)
      return;

    const selectedShape = this.existingShapes[this.selectedShapeIndex];
    if (e.key === "Enter" && selectedShape?.type === "text") {
      // tldraw: Enter on a selected text shape starts editing it
      e.preventDefault();
      this.textEditing(selectedShape.x, selectedShape.y, selectedShape);
      return;
    }

    if (e.key === "Delete" || e.key === "Backspace") {
      const shape = this.existingShapes[this.selectedShapeIndex];
      this.existingShapes.splice(this.selectedShapeIndex, 1);
      this.selectedShapeIndex = null;
      this.clearCanvas();

      this.send({
        type: "shape_delete",
        shapeId: shape.id,
        roomId: this.roomId,
      });
    } else if (e.key === "Escape") {
      this.selectedShapeIndex = null;
      this.clearCanvas();
    }
  };

  setTool(
    tool:
      | "circle"
      | "pencil"
      | "rect"
      | "line"
      | "diamond"
      | "arrow"
      | "grab"
      | "select"
      | "text"
      | "eraser"
  ) {
    if (tool !== "select") {
      this.selectedShapeIndex = null;
      this.activeHandle = null;
      this.resizeAnchor = null;
      this.isDraggingShape = false;
    }
    this.eraserMarkedIds.clear();
    this.selectedTool = tool;
    this.clearCanvas();
  }

  async init() {
    if (this.isStandalone) {
      try {
        const storedShapes = localStorage.getItem(CANVAS_STORAGE_KEY);
        if (storedShapes) {
          const parsedData = JSON.parse(storedShapes);
          this.existingShapes = [...this.existingShapes, ...parsedData];
        }
      } catch (e) {
        console.error("Error loading shapes from localStorage: ", e);
      }
    }

    this.existingShapes = this.existingShapes.filter(isKnownShape);
    this.existingShapes = this.applyPending(this.existingShapes);

    try {
      const storedViewport = localStorage.getItem(this.viewportStorageKey());
      if (storedViewport) {
        const { panX, panY, scale } = JSON.parse(storedViewport);
        this.panX = panX;
        this.panY = panY;
        this.scale = scale;
        this.onScaleChange(this.scale);
      }
    } catch (e) {
      console.error("Error loading viewport from localStorage:", e);
    }

    Object.values(FONT_FAMILIES).forEach((f) => {
      document.fonts.load(`20px ${f.css}`).then(() => this.clearCanvas());
    });

    this.clearCanvas();
  }

  // ClearCanvas(){} -> Clears everything; Redraws the permanent shapes; Draw the current preview shape
  clearCanvas() {
    if (this.destroyed) return;

    // panning and zooming using setTransform()
    this.ctx.setTransform(this.scale, 0, 0, this.scale, this.panX, this.panY);
    this.ctx.clearRect(
      -this.panX / this.scale,
      -this.panY / this.scale,
      this.canvas.width / this.scale,
      this.canvas.height / this.scale
    );

    // Sets the background to black:
    this.ctx.fillStyle = "rgba(0, 0, 0)";
    // this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.fillRect(
      -this.panX / this.scale,
      -this.panY / this.scale,
      this.canvas.width / this.scale,
      this.canvas.height / this.scale
    );

    // Every shape stroke defaults to white — set explicitly here rather than relying on
    // whatever strokeStyle a previous draw call happened to leave on the context (only "rect"
    // ever set it itself, so on a fresh canvas every other shape type drew invisibly in the
    // default black, matching the background, until *something* else set it to white first).
    //this.ctx.strokeStyle = "rgba(255, 255, 255)";

    // Redraws Existing Shapes
    this.existingShapes.forEach((shape) => {
      if (shape.id === this.editingShapeId) return; // being edited live in the textarea overlay
      if(this.remotePreviews.has(shape.id)) return;

      // A single malformed/legacy shape (mismatched fields for its type, producing NaN
      // geometry) must not be able to abort this loop and hide every shape after it —
      // e.g. ctx.ellipse() throws synchronously on non-finite radii.
      try {
        this.drawShape(shape);
      } catch (e) {
        console.error("Skipping shape that failed to render:", shape, e);
      }
    });

    this.remotePreviews.forEach(({shape}) => {
      try {
        this.drawShape(shape)
      } catch (e) {
        console.error("Skipping remote preview that failed to render:", shape, e)
      }
    })

    if (this.enableTextArea && this.editingBox) {
      // text being typed: selection box only, no handles (like tldraw while editing)
      const editing = this.existingShapes.find((s) => s.id === this.editingShapeId);
      this.drawSelectionOutline(
        { id: "__editing__", type: "text", rotation: editing?.rotation ?? 0, strokeColour: "", text: "",
          fontSize: 0, ...this.editingBox } as Shape,
        false
      );
    } else if (
      this.selectedShapeIndex !== null &&
      this.existingShapes[this.selectedShapeIndex]
    ) {
      // this.drawSelectionOutline(this.existingShapes[this.selectedShapeIndex]);

      // if someone move the shape that you selected, your selection box would stay at the same postion
      const sel = this.existingShapes[this.selectedShapeIndex];
      this.drawSelectionOutline(this.remotePreviews.get(sel.id)?.shape ?? sel);
    }
    this.drawRemoteCursors(); // last, so cursors sit on top of shapes and selection boxes
    this.syncPanel();
  }

  // copies of the current shapes, for moving the standalone drawing into a new room
  getShapes(): Shape[] {
    return this.existingShapes.map((s) => ({ ...s }));
  }

  clearAllShapes() {
    if (!this.isStandalone) return;
    this.existingShapes = [];
    this.selectedShapeIndex = null;
    this.activeHandle = null;
    this.isDraggingShape = false;
    this.eraserMarkedIds.clear();
    localStorage.removeItem(CANVAS_STORAGE_KEY);
    this.syncPanel();
    this.clearCanvas();
  }

  private drawShape(shape: Shape) {
    const box = SelectionLogic.getBoundingBox(shape);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    this.ctx.save();
    try {
      this.ctx.globalAlpha = this.eraserMarkedIds.has(shape.id)
        ? ERASER_DIM_OPACITY
        : 1;
      this.ctx.translate(cx, cy);
      this.ctx.rotate(shape.rotation);
      this.ctx.translate(-cx, -cy);
      this.ctx.strokeStyle = shape.strokeColour ?? DEFAULT_STROKE_COLOUR;
      this.ctx.lineWidth =
        shape.type !== "text"
          ? (shape.strokeWidth ?? DEFAULT_STROKE_WIDTH)
          : this.ctx.lineWidth;
      const strokeWidth =
        shape.type !== "text"
          ? (shape.strokeWidth ?? DEFAULT_STROKE_WIDTH)
          : DEFAULT_STROKE_WIDTH;
      const strokeStyle =
        shape.type !== "text"
          ? (shape.strokeStyle ?? DEFAULT_STROKE_STYLE)
          : "solid";
      this.ctx.setLineDash(
        strokeStyle === "dashed"
          ? [strokeWidth * 8, strokeWidth * 2]
          : strokeStyle === "dotted"
            ? [strokeWidth, strokeWidth * 2]
            : []
      );
      // non-null only for a sketchy (artist/cartoonist) rough-capable shape; architect keeps the
      // native canvas path below exactly as before
      const rough =
        isRoughShape(shape) &&
        (shape.sloppiness ?? DEFAULT_SLOPPINESS) !== "architect"
          ? this.getRoughOptions(shape, box)
          : null;
      // Drawing logic of each shape type
      if (shape.type === "rect") {
        const edge = shape.strokeEdge ?? DEFAULT_STROKE_EDGE;
        const x = Math.min(shape.x, shape.x + shape.width);
        const y = Math.min(shape.y, shape.y + shape.height);
        const w = Math.abs(shape.width);
        const h = Math.abs(shape.height);
        let radius = 0;
        if (edge === "round") {
          radius = Math.min(Math.max(w, h) / 20, w / 2, h / 2);
        }
        if (rough) {
          if (radius > 0) {
            const corners = [
              { x, y },
              { x: x + w, y },
              { x: x + w, y: y + h },
              { x, y: y + h },
            ];
            this.roughCanvas.path(
              this.roundedPolygonSvgPath(corners, radius),
              rough
            );
          } else {
            this.roughCanvas.rectangle(x, y, w, h, rough);
          }
        } else {
          this.ctx.beginPath();
          this.ctx.roundRect(x, y, w, h, radius);
          this.ctx.fillStyle = shape.bgFill ?? DEFAULT_BG_FILL;
          this.ctx.fill();
          this.ctx.stroke();
        }
      } else if (shape.type === "circle") {
        if (rough) {
          // roughjs takes the full width/height, not radii
          this.roughCanvas.ellipse(
            shape.x,
            shape.y,
            Math.abs(shape.radiusX) * 2,
            Math.abs(shape.radiusY) * 2,
            rough
          );
        } else {
          this.ctx.beginPath();
          this.ctx.ellipse(
            shape.x,
            shape.y,
            Math.abs(shape.radiusX),
            Math.abs(shape.radiusY),
            0, // here 0 is the rotation of the ellipse
            0, // here 0 is the rotation of the ellipse
            Math.PI * 2
          );
          this.ctx.fillStyle = shape.bgFill ?? DEFAULT_BG_FILL;
          this.ctx.fill();
          this.ctx.closePath();
          this.ctx.stroke();
        }
      } else if (shape.type === "line") {
        if (rough) {
          this.roughCanvas.line(
            shape.startX,
            shape.startY,
            shape.endX,
            shape.endY,
            rough
          );
        } else {
          this.ctx.beginPath();
          this.ctx.moveTo(shape.startX, shape.startY);
          this.ctx.lineTo(shape.endX, shape.endY);
          this.ctx.stroke();
        }
      } else if (shape.type === "triangle") {
        const height = (shape.side * Math.sqrt(3)) / 2;
        const vertices = [
          { x: shape.x + shape.side / 2, y: shape.y },
          { x: shape.x, y: shape.y + height },
          { x: shape.x + shape.side, y: shape.y + height },
        ];
        const edge = shape.strokeEdge ?? DEFAULT_STROKE_EDGE;
        let radius = 0;
        if (edge === "round") {
          radius = Math.max(0, Math.min(shape.side / 20, height / 2));
        }

        if (rough) {
          this.drawRoughPolygon(vertices, radius, rough);
        } else {
          this.ctx.beginPath();
          this.tracePolygonPath(vertices, radius);
          this.ctx.fillStyle = shape.bgFill ?? DEFAULT_BG_FILL;
          this.ctx.fill();
          this.ctx.stroke();
        }
      } else if (shape.type === "pencil" && Array.isArray(shape.points)) {
        if (shape.points && shape.points.length > 1) {
          this.ctx.beginPath();
          this.ctx.moveTo(shape.points[0].x, shape.points[0].y);
          shape.points.forEach((point) => {
            this.ctx.lineTo(point.x, point.y);
          });

          //----applying bg fill logic for pencil------
          if (SelectionLogic.isPencilPathClosed(shape.points)) {
            this.ctx.fillStyle = shape.bgFill ?? DEFAULT_BG_FILL;
            this.ctx.fill();
          }
          this.ctx.stroke();
        }
      } else if (shape.type === "diamond") {
        this.ctx.fillStyle = shape.bgFill ?? DEFAULT_BG_FILL;
        const edge = shape.strokeEdge ?? DEFAULT_STROKE_EDGE;
        const sideLength = Math.min(
          Math.hypot(shape.width / 2, shape.height / 2),
          shape.width,
          shape.height
        );
        let radius = 0;
        if (edge === "round") {
          radius = Math.max(
            0,
            Math.min(
              sideLength * 0.08,
              Math.min(shape.width, shape.height) * 0.15
            )
          );
        }
        if (rough) {
          this.drawRoughPolygon(
            this.diamondVertices(shape.x, shape.y, shape.width, shape.height),
            radius,
            rough
          );
        } else {
          this.DiamondShape(
            shape.x,
            shape.y,
            shape.width,
            shape.height,
            radius
          );
        }
      } else if (shape.type === "arrow") {
        this.ArrowShape(shape.x, shape.y, shape.toX, shape.toY, rough ?? undefined);
      } else if (shape.type === "text") {
        const family = shape.fontFamily ?? DEFAULT_FONT_FAMILY;
        const align = shape.textAlign ?? DEFAULT_TEXT_ALIGN;
        this.ctx.fillStyle = shape.strokeColour ?? DEFAULT_STROKE_COLOUR;
        this.ctx.font = `${shape.fontSize}px ${FONT_FAMILIES[family].css}`;
        this.ctx.textBaseline = "top";
        this.ctx.textAlign = align;
        const tx =
          align === "center"
            ? shape.x + shape.width / 2
            : align === "right"
              ? shape.x + shape.width
              : shape.x;
        shape.text.split("\n").forEach((line, i) => {
          this.ctx.fillText(
            line,
            tx,
            shape.y + i * shape.fontSize * LINE_HEIGHT
          );
        });
      }
    } finally {
      this.ctx.restore();
    }
  }

  // mouseDownHandler: User presses the mouse button; shapes begin to draw; Records where the user started to clicking
  mouseDownHandler = (e: MouseEvent) => {
    // tldraw: clicking the canvas while typing ends the edit, and the same click then does its
    // normal job (select another shape, deselect, start a drag) — so commit first, then carry on
    if (this.enableTextArea) {
      e.preventDefault(); // keep the textarea's blur from racing this handler
      this.finishTextEditing?.();
    }
    const { x, y } = this.transformScreenToWorld(e.clientX, e.clientY);
    this.clicked = true;
    this.previewSeed = rough.newSeed(); // a fresh wobble per drag, reused by the shape created on mouseup
    this.drawingShapeId = crypto.randomUUID() // the preview amd the final shape share this id 

    this.startX = x;
    this.startY = y;

    if (this.selectedTool === "select") {
      // if a shape is already selected, check its resize handles before re-hit-testing
      if (this.selectedShapeIndex !== null) {
        const selected = this.existingShapes[this.selectedShapeIndex];
        // padded to match the visual selection outline/handles drawn in drawSelectionOutline —
        // padding is symmetric so this doesn't move the rotation pivot (box center) at all
        const box = SelectionLogic.getPaddedBox(
          SelectionLogic.getBoundingBox(selected),
          SELECTION_PADDING / this.scale
        );
        const local = SelectionLogic.toLocalPoint(x, y, box, selected.rotation);
        // fingers need bigger targets than the 8px squares drawn on screen, but never more than
        // half the shape's longer side, or a small shape would be all handles and impossible to move
        const handleHitSize = this.isTouchInput
          ? Math.max(
              HANDLE_SCREEN_SIZE,
              Math.min(TOUCH_HANDLE_SIZE, (Math.max(box.width, box.height) * this.scale) / 2)
            )
          : HANDLE_SCREEN_SIZE;
        const rotateHitRadius = this.isTouchInput ? TOUCH_ROTATE_RADIUS : HANDLE_SCREEN_SIZE;
        const rotateHandlePos = SelectionLogic.getRotateHandlePosition(
          box,
          ROTATE_HANDLE_OFFSET / this.scale
        );
        const distToRotateHandle = Math.hypot(
          local.x - rotateHandlePos.x,
          local.y - rotateHandlePos.y
        );
        if (distToRotateHandle <= rotateHitRadius / this.scale) {
          const cx = box.x + box.width / 2;
          const cy = box.y + box.height / 2;
          this.isRotating = true;
          this.rotationPivot = { x: cx, y: cy };
          this.rotationStartAngle = Math.atan2(y - cy, x - cx);
          this.shapeRotationAtStart = selected.rotation;
          return;
        }
        const handle = SelectionLogic.hitTestHandle(
          box,
          local.x,
          local.y,
          handleHitSize / this.scale
        );
        if (handle) {
          this.activeHandle = handle;
          this.resizeAnchor = SelectionLogic.getResizeAnchor(box, handle);
          this.resizeStartBox = box;
          this.resizeRotation = selected.rotation;
          return;
        }
      }

      const hitIndex = SelectionLogic.hitTest(
        this.existingShapes,
        x,
        y,
        (this.isTouchInput ? TOUCH_HIT_PADDING : HIT_TEST_PADDING) / this.scale
      );
      this.selectedShapeIndex = hitIndex;
      this.isDraggingShape = hitIndex !== null;
      this.clearCanvas();
      return;
    }

    if (this.selectedTool === "eraser") {
      if (e.button === 0) this.markAlongPath(x, y);
      return;
    }

    if (this.selectedTool === "grab") {
      // grab tool stores raw client coords, not world coords —
      // the mousemove handler re-derives world coords from these each frame

      this.startX = e.clientX;
      this.startY = e.clientY;
    }

    if (this.selectedTool === "pencil") {
      this.currentPencilStroke = [{ x: this.startX, y: this.startY }];
    }

    if (this.selectedTool === "text" && !this.enableTextArea) {
      this.textEditing(x, y);
      return;
    }
  };

  // mouseUpHandler: When user release the mouse button, it finalizes the shape and saves it permanently
  mouseUpHandler = (e: MouseEvent) => {
    this.clicked = false;

    this.cancelPreview();

    if (this.selectedTool === "select") {
      const wasEditing =
        this.activeHandle !== null || this.isDraggingShape || this.isRotating;
      const editedIndex = this.selectedShapeIndex;
      this.activeHandle = null;
      this.resizeAnchor = null;
      this.resizeStartBox = null;
      this.isDraggingShape = false;
      this.isRotating = false;
      this.rotationPivot = null;

      if (wasEditing && editedIndex !== null) {
        const shape = this.existingShapes[editedIndex];
        this.send({
          type: "shape_update",
          shapeId: shape.id,
          message: JSON.stringify({ shape }),
          roomId: this.roomId,
        });
      }
      return; // select tool never creates a new shape
    }

    const { x: endX, y: endY } = this.transformScreenToWorld(
      e.clientX,
      e.clientY
    );
    
    const shape = this.buildShape(endX, endY, this.drawingShapeId ?? crypto.randomUUID())
    this.drawingShapeId = null;
    if(this.selectedTool === "pencil"){
      this.currentPencilStroke = []
    }

    if (!shape) {
      return;
    }

    this.existingShapes.push(shape);

    this.send({
      type: "chat",
      shapeId: shape.id,
      message: JSON.stringify({
        shape,
      }),
      roomId: this.roomId,
    });

    // like Excalidraw: finishing a shape switches to the select tool with the new shape selected,
    // so it can be moved/resized/restyled right away (pencil strokes included)
    this.selectedTool = "select";
    this.selectedShapeIndex = this.existingShapes.length - 1; // just pushed, so it's the last one
    this.onToolChange?.("select");
    this.clearCanvas();
  };

  // Common fields of a temporary shape the live preview hands to drawShape in sketchy mode,
  // so the preview draws through the exact same rough code (and seed) as the final shape
  private previewBase() {
    return {
      id: "__preview__",
      rotation: 0,
      strokeColour: this.currentStrokeColour,
      strokeWidth: this.currentStrokeWidth,
      strokeStyle: this.currentStrokeStyle,
      sloppiness: this.currentSloppiness,
      seed: this.previewSeed,
    };
  }

  // mouseMoveHandler: While user drag the mouse it shows live preview of the shape.
  mouseMoveHandler = (e: MouseEvent) => {
    // cursor first: it applies to every tool, button held or not, and some branches below return early
    const world = this.transformScreenToWorld(e.clientX, e.clientY);
    this.sendCursor(world.x, world.y);

    if (this.clicked) {
      const selectedTool: Tool = this.selectedTool;
      const { x: curX, y: curY } =
        selectedTool === "grab"
          ? { x: e.clientX, y: e.clientY }
          : this.transformScreenToWorld(e.clientX, e.clientY);
      const width = curX - this.startX;
      const height = curY - this.startY;
      // the eraser draws no preview, and markAlongPath redraws when a shape gets marked — redrawing
      // every room's shapes on every move here can block the eraser trail's animation frames
      if (selectedTool !== "eraser") this.clearCanvas();

      this.ctx.strokeStyle = this.currentStrokeColour;
      this.ctx.lineWidth = this.currentStrokeWidth;
      this.ctx.fillStyle = this.currentBgFill;

      this.ctx.setLineDash(
        this.currentStrokeStyle === "dashed"
          ? [this.currentStrokeWidth * 8, this.currentStrokeWidth * 2]
          : this.currentStrokeStyle === "dotted"
            ? [this.currentStrokeWidth, this.currentStrokeWidth * 2]
            : []
      );

      if (selectedTool === "rect") {
        const x = Math.min(this.startX, this.startX + width);
        const y = Math.min(this.startY, this.startY + height);
        const w = Math.abs(width);
        const h = Math.abs(height);
        let radius = 0;
        if (this.currentStrokeEdge === "round") {
          radius = Math.min(Math.max(w, h) / 20, w / 2, h / 2);
        }
        if (this.currentSloppiness !== "architect") {
          this.drawShape({
            ...this.previewBase(),
            type: "rect",
            x,
            y,
            width: w,
            height: h,
            bgFill: this.currentBgFill,
            strokeEdge: this.currentStrokeEdge,
          });
        } else {
          this.ctx.beginPath();
          this.ctx.roundRect(x, y, w, h, radius);
          this.ctx.fill();
          this.ctx.stroke();
        }
      } else if (selectedTool === "circle") {
        const dx = curX - this.startX;
        const dy = curY - this.startY;
        const radiusX = Math.abs(dx / 2);
        const radiusY = Math.abs(dy / 2);
        const x = this.startX + dx / 2;
        const y = this.startY + dy / 2;

        if (this.currentSloppiness !== "architect") {
          this.drawShape({
            ...this.previewBase(),
            type: "circle",
            x,
            y,
            radiusX,
            radiusY,
            bgFill: this.currentBgFill,
            strokeEdge: this.currentStrokeEdge,
          });
        } else {
          this.ctx.beginPath();
          this.ctx.ellipse(
            x,
            y,
            Math.abs(radiusX),
            Math.abs(radiusY),
            0,
            0,
            Math.PI * 2
          );
          this.ctx.fill();
          this.ctx.closePath();
          this.ctx.stroke();
        }
      } else if (selectedTool === "line") {
        if (this.currentSloppiness !== "architect") {
          this.drawShape({
            ...this.previewBase(),
            type: "line",
            startX: this.startX,
            startY: this.startY,
            endX: curX,
            endY: curY,
          });
        } else {
          this.ctx.beginPath();
          this.ctx.moveTo(this.startX, this.startY);
          this.ctx.lineTo(curX, curY);
          this.ctx.stroke();
        }
      } else if (selectedTool === "pencil") {
        this.currentPencilStroke.push({ x: curX, y: curY });
        this.ctx.beginPath();
        this.ctx.moveTo(
          this.currentPencilStroke[0].x,
          this.currentPencilStroke[0].y
        );
        this.currentPencilStroke.forEach((point) => {
          this.ctx.lineTo(point.x, point.y);
        });
        this.ctx.stroke();
      } else if (selectedTool === "diamond") {
        const dx = curX - this.startX;
        const dy = curY - this.startY;
        const cx = this.startX + dx / 2;
        const cy = this.startY + dy / 2;
        const width = Math.abs(dx);
        const height = Math.abs(dy);
        const sideLength = Math.min(
          Math.hypot(width / 2, height / 2),
          width,
          height
        );
        let radius = 0;
        if (this.currentStrokeEdge === "round") {
          radius = Math.max(
            0,
            Math.min(sideLength * 0.08, Math.min(width, height) * 0.15)
          );
        }
        if (this.currentSloppiness !== "architect") {
          this.drawShape({
            ...this.previewBase(),
            type: "diamond",
            x: cx,
            y: cy,
            width,
            height,
            bgFill: this.currentBgFill,
            strokeEdge: this.currentStrokeEdge,
          });
        } else {
          this.DiamondShape(cx, cy, width, height, radius);
        }
      } else if (selectedTool === "arrow") {
        if (this.currentSloppiness !== "architect") {
          this.drawShape({
            ...this.previewBase(),
            type: "arrow",
            x: this.startX,
            y: this.startY,
            toX: curX,
            toY: curY,
          });
        } else {
          this.ArrowShape(this.startX, this.startY, curX, curY);
        }
      } else if (selectedTool === "select") {
        if (
          this.isRotating &&
          this.rotationPivot !== null &&
          this.selectedShapeIndex !== null
        ) {
          const pivot = this.rotationPivot;
          const currentAngle = Math.atan2(curY - pivot.y, curX - pivot.x);
          const delta = currentAngle - this.rotationStartAngle;
          this.existingShapes[this.selectedShapeIndex] = {
            ...this.existingShapes[this.selectedShapeIndex],
            rotation: this.shapeRotationAtStart + delta,
          };
        } else if (
          this.activeHandle !== null &&
          this.resizeAnchor !== null &&
          this.selectedShapeIndex !== null &&
          this.resizeStartBox
        ) {
          const anchor = this.resizeAnchor;
          const localPoint = SelectionLogic.toLocalPoint(
            curX,
            curY,
            this.resizeStartBox,
            this.resizeRotation
          );
          // anchor/localPoint are both padded-outline corners (resizeAnchor/resizeStartBox were
          // captured from the padded box) — shrink back by the same padding to get the shape's
          // real, unpadded geometry before writing it
          const paddedBox = {
            x: Math.min(anchor.x, localPoint.x),
            y: Math.min(anchor.y, localPoint.y),
            width: Math.abs(localPoint.x - anchor.x),
            height: Math.abs(localPoint.y - anchor.y),
          };
          const unpadded = SelectionLogic.getPaddedBox(
            paddedBox,
            -(SELECTION_PADDING / this.scale)
          );
          // un-padding subtracts 2×padding from each side, so dragging the handle to within
          // one padding of the anchor would yield a negative width/height (→ negative
          // ellipse radius, inverted rect, etc.) — clamp the size at 0
          const box = {
            ...unpadded,
            width: Math.max(0, unpadded.width),
            height: Math.max(0, unpadded.height),
          };
          this.existingShapes[this.selectedShapeIndex] =
            SelectionLogic.applyBoundingBox(
              this.existingShapes[this.selectedShapeIndex],
              box,
              {
                anchorRight: anchor.x > localPoint.x,
                anchorBottom: anchor.y > localPoint.y,
              }
            );
        } else if (this.isDraggingShape && this.selectedShapeIndex !== null) {
          const dx = curX - this.startX;
          const dy = curY - this.startY;
          this.existingShapes[this.selectedShapeIndex] =
            SelectionLogic.translateShape(
              this.existingShapes[this.selectedShapeIndex],
              dx,
              dy
            );
          this.startX = curX;
          this.startY = curY;
        }

        if(
          (this.isRotating || this.activeHandle !== null || this.isDraggingShape)
          &&
          this.selectedShapeIndex !== null
        ) {
          this.sendPreview(this.existingShapes[this.selectedShapeIndex])
        }
        this.clearCanvas();
      } else if (selectedTool === "eraser") {
        // mouseup is only heard on the canvas, so a release over the toolbar never reaches
        // mouseUpHandler — without this check the eraser keeps deleting with no button held
        if ((e.buttons & 1) === 0) {
          this.finishErasing();
          return;
        }
        this.markAlongPath(curX, curY);
      } else if (this.clicked && selectedTool === "grab") {
        const { x: trasformedX, y: transformedY } = this.transformScreenToWorld(
          e.clientX,
          e.clientY
        );
        const { x: startTransformedX, y: startTransformedY } =
          this.transformScreenToWorld(this.startX, this.startY);

        const deltaX = trasformedX - startTransformedX;
        const deltaY = transformedY - startTransformedY;

        this.panX += deltaX * this.scale;
        this.panY += deltaY * this.scale;
        this.startX = e.clientX;
        this.startY = e.clientY;

        this.saveViewport(); // for saving to localstorage

        this.clearCanvas();
      }

      if(DRAW_TOOLS.includes(selectedTool) && this.drawingShapeId) {
        const preview = this.buildShape(curX, curY, this.drawingShapeId);
        if(preview) {
          this.sendPreview(preview);
        }
      }
    }
  };

  mouseWheelHandler = (e: WheelEvent) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      // zoom
      const scaleAmount = -e.deltaY / 200; // for scrollling "up" // -ve deltaY means zoom in
      const newScale = Game.clampScale(this.scale * (1 + scaleAmount));

      const mouseX = e.clientX - this.canvas.offsetLeft;
      const mouseY = e.clientY - this.canvas.offsetTop;

      const worldX = (mouseX - this.panX) / this.scale;
      const worldY = (mouseY - this.panY) / this.scale;

      this.panX -= worldX * (newScale - this.scale);
      this.panY -= worldY * (newScale - this.scale);

      this.scale = newScale;
      this.onScaleChange(this.scale);
      this.saveViewport(); // for saving to localstorage
    } else {
      // pan
      ((this.panX -= e.deltaX), (this.panY -= e.deltaY));
      this.saveViewport(); // for saving to localstorage
    }
    this.clearCanvas();
  };

  dblClickHandler = (e: MouseEvent) => {
    if (this.selectedTool !== "select" || this.enableTextArea) return;
    const { x, y } = this.transformScreenToWorld(e.clientX, e.clientY);
    const i = SelectionLogic.hitTest(
      this.existingShapes,
      x,
      y,
      HIT_TEST_PADDING / this.scale
    );
    if (i === null) return;
    const shape = this.existingShapes[i];
    if (shape.type !== "text") return;
    this.textEditing(shape.x, shape.y, shape);
  };

  initMouseHandlers() {
    this.canvas.addEventListener("mouseup", this.mouseUpHandler);
    this.canvas.addEventListener("mousedown", this.mouseDownHandler);
    this.canvas.addEventListener("mousemove", this.mouseMoveHandler);
    this.canvas.addEventListener("wheel", this.mouseWheelHandler, {
      passive: false,
    });
    this.canvas.addEventListener("dblclick", this.dblClickHandler);
    this.canvas.addEventListener("mouseleave", this.mouseLeaveHandler);
    // passive: false so the handlers can preventDefault() (no page scroll, no emulated mouse events)
    this.canvas.addEventListener("touchstart", this.touchStartHandler, { passive: false });
    this.canvas.addEventListener("touchmove", this.touchMoveHandler, { passive: false });
    this.canvas.addEventListener("touchend", this.touchEndHandler, { passive: false });
    this.canvas.addEventListener("touchcancel", this.touchCancelHandler);
  }

  //-------------------------------Touch------------------------------

  // One finger is replayed as mouse events (CollabyDraw's approach), so every tool works without
  // touch-specific code. They're real, bubbling events rather than direct handler calls, because
  // EraserTrail, finishErasing and the toolbar's popover listen on window/document.
  // Two fingers pan and zoom, which CollabyDraw doesn't have.
  private dispatchMouse(type: "mousedown" | "mousemove" | "mouseup" | "dblclick", t: Touch) {
    this.canvas.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: t.clientX,
        clientY: t.clientY,
        button: 0,
        buttons: type === "mousedown" || type === "mousemove" ? 1 : 0,
      })
    );
  }

  private measurePinch(touches: TouchList) {
    const [a, b] = [touches[0], touches[1]];
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (a.clientX + b.clientX) / 2 - rect.left,
      y: (a.clientY + b.clientY) / 2 - rect.top,
      distance: Math.max(1, Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)),
    };
  }

  // targetTouches = fingers on the canvas only, so a thumb resting on the toolbar isn't a pinch
  touchStartHandler = (e: TouchEvent) => {
    e.preventDefault();
    if (e.targetTouches.length >= 2) {
      // the first finger has already started a stroke or drag: undo it, this is a pinch
      if (this.touchMode === "draw") this.cancelGesture();
      this.touchMode = "pinch";
      this.pinchLast = this.measurePinch(e.targetTouches);
      return;
    }

    const t = e.targetTouches[0];
    this.touchMode = "draw";
    this.touchMoved = false;
    this.touchStartPos = { x: t.clientX, y: t.clientY };
    this.touchShapeBefore = null;
    // text opens on touchend: iOS only shows the keyboard for a focus() made there
    if (this.selectedTool === "text") return;

    this.isTouchInput = true;
    this.dispatchMouse("mousedown", t);
    this.isTouchInput = false;
    if (this.selectedShapeIndex !== null) {
      this.touchShapeBefore = this.existingShapes[this.selectedShapeIndex] ?? null;
    }
  };

  touchMoveHandler = (e: TouchEvent) => {
    e.preventDefault();
    if (this.touchMode === "pinch") {
      if (e.targetTouches.length < 2) return; // one finger lifted: wait for the other
      const last = this.pinchLast;
      const now = this.measurePinch(e.targetTouches);
      const newScale = Game.clampScale((this.scale * now.distance) / last.distance);
      // the world point that was between the fingers stays between them (pan + zoom in one step)
      this.panX = now.x - ((last.x - this.panX) / this.scale) * newScale;
      this.panY = now.y - ((last.y - this.panY) / this.scale) * newScale;
      this.scale = newScale;
      this.pinchLast = now;
      this.onScaleChange(this.scale);
      this.saveViewport();
      this.requestRedraw();
      return;
    }
    if (this.touchMode !== "draw") return;

    const t = e.targetTouches[0];
    if (!this.touchMoved) {
      const { x, y } = this.touchStartPos;
      // a finger never holds perfectly still; without this every tap would nudge the shape
      if (Math.hypot(t.clientX - x, t.clientY - y) < TOUCH_TAP_SLOP) return;
      this.touchMoved = true;
    }
    if (this.selectedTool !== "text") this.dispatchMouse("mousemove", t);
  };

  touchEndHandler = (e: TouchEvent) => {
    e.preventDefault();
    if (this.touchMode !== "draw") {
      if (e.targetTouches.length === 0) this.touchMode = "none";
      return;
    }
    this.touchMode = "none";
    const t = e.changedTouches[0];
    const tool = this.selectedTool; // mouseup switches back to "select" after a new shape

    if (tool === "text") {
      if (this.touchMoved) return;
      this.dispatchMouse("mousedown", t);
      this.dispatchMouse("mouseup", t);
      this.enableTextArea?.focus();
      return;
    }
    if (!this.touchMoved && DRAW_TOOLS.includes(tool)) {
      this.cancelGesture(); // a tap would leave an invisible zero-size shape behind
      return;
    }

    this.dispatchMouse("mouseup", t);
    this.mouseLeaveHandler(); // no finger, no pointer: hide our cursor for the others

    if (tool !== "select" || this.touchMoved) return;
    // double tap = double click (edits a text shape)
    const now = performance.now();
    const isDoubleTap =
      now - this.lastTap.time < DOUBLE_TAP_MS &&
      Math.hypot(t.clientX - this.lastTap.x, t.clientY - this.lastTap.y) < DOUBLE_TAP_DISTANCE;
    this.lastTap = { x: t.clientX, y: t.clientY, time: isDoubleTap ? 0 : now };
    if (isDoubleTap) {
      this.dispatchMouse("dblclick", t);
      this.enableTextArea?.focus();
    }
  };

  // the browser took the touch over (a call, a system gesture)
  touchCancelHandler = () => {
    if (this.touchMode === "draw") this.cancelGesture();
    this.touchMode = "none";
  };

  // Drops whatever the pressed finger was doing, without saving it. Other clients may have seen
  // previews of it; those expire by themselves (PREVIEW_STALE_MS).
  private cancelGesture() {
    this.clicked = false;
    this.cancelPreview();
    this.drawingShapeId = null;
    this.currentPencilStroke = [];
    this.activeHandle = null;
    this.resizeAnchor = null;
    this.resizeStartBox = null;
    this.isDraggingShape = false;
    this.isRotating = false;
    this.rotationPivot = null;
    this.eraserMarkedIds.clear();

    const before = this.touchShapeBefore;
    this.touchShapeBefore = null;
    if (before) {
      const i = this.existingShapes.findIndex((s) => s.id === before.id);
      if (i !== -1) this.existingShapes[i] = before;
    }
    // on window, not the canvas: ends EraserTrail's stroke without running mouseUpHandler
    window.dispatchEvent(new MouseEvent("mouseup"));
    this.mouseLeaveHandler();
    this.clearCanvas();
  }

  // TODO:-----------Shape Logic...will be moved to saperate file later on----------------

  DiamondShape(
    centerX: number,
    centerY: number,
    width: number,
    height: number,
    radius = 0
  ) {
    const vertices = this.diamondVertices(centerX, centerY, width, height);

    this.ctx.beginPath();
    this.tracePolygonPath(vertices, radius);
    this.ctx.fill();
    this.ctx.stroke();
  }

  // top, right, bottom, left around the centre — shared by the native and rough diamond paths
  private diamondVertices(
    centerX: number,
    centerY: number,
    width: number,
    height: number
  ) {
    const halfWidth = width / 2;
    const halfHeight = height / 2;
    return [
      { x: centerX, y: centerY - halfHeight },
      { x: centerX + halfWidth, y: centerY },
      { x: centerX, y: centerY + halfHeight },
      { x: centerX - halfWidth, y: centerY },
    ];
  }

  // sketchy triangle/diamond: Q-curve path when rounded, plain rough polygon when sharp
  private drawRoughPolygon(
    vertices: { x: number; y: number }[],
    radius: number,
    options: Options
  ) {
    if (radius > 0) {
      this.roughCanvas.path(
        this.roundedPolygonSvgPath(vertices, radius),
        options
      );
    } else {
      this.roughCanvas.polygon(
        vertices.map((v) => [v.x, v.y] as [number, number]),
        options
      );
    }
  }

  ArrowShape(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    roughOpts?: Options
  ) {
    var arrowHeadAngle = Math.atan2(toY - fromY, toX - fromX);
    var ARROW_HEAD_LENGTH = 10;

    const arrowLength = ARROW_HEAD_LENGTH;

    const arrowX1 = toX - arrowLength * Math.cos(arrowHeadAngle - Math.PI / 6);
    const arrowY1 = toY - arrowLength * Math.sin(arrowHeadAngle - Math.PI / 6);
    const arrowX2 = toX - arrowLength * Math.cos(arrowHeadAngle + Math.PI / 6);
    const arrowY2 = toY - arrowLength * Math.sin(arrowHeadAngle + Math.PI / 6);

    if (roughOpts) {
      this.roughCanvas.line(fromX, fromY, toX, toY, roughOpts);
      this.roughCanvas.line(toX, toY, arrowX1, arrowY1, roughOpts);
      this.roughCanvas.line(toX, toY, arrowX2, arrowY2, roughOpts);
      return;
    }

    this.ctx.beginPath();
    this.ctx.moveTo(fromX, fromY);
    this.ctx.lineTo(toX, toY);
    this.ctx.lineTo(arrowX1, arrowY1);
    this.ctx.moveTo(toX, toY);
    this.ctx.lineTo(arrowX2, arrowY2);
    this.ctx.stroke();
  }

  //----------------------------Panning and Zooming-----------------------------------------------

  transformScreenToWorld(
    clientX: number,
    clientY: number
  ): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const x = (clientX - rect.left - this.panX) / this.scale;
    const y = (clientY - rect.top - this.panY) / this.scale;
    return { x, y };
  }

  // keeps zoom inside MIN_ZOOM..MAX_ZOOM — without a limit, drawing while zoomed far out
  // creates shapes with enormous world coordinates (see room 15 in logic.md)
  static clampScale(scale: number) {
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
  }

  // zoom around the centre of the screen (used by the zoom buttons)
  setScale(scale: number) {
    const newScale = Game.clampScale(scale);
    const rect = this.canvas.getBoundingClientRect();

    // convert the screen centre to world coordinates first, same as mouseWheelHandler does
    // for the cursor — this keeps the point under the screen centre fixed while zooming
    const worldCenterX = (rect.width / 2 - this.panX) / this.scale;
    const worldCenterY = (rect.height / 2 - this.panY) / this.scale;

    this.panX -= worldCenterX * (newScale - this.scale);
    this.panY -= worldCenterY * (newScale - this.scale);

    this.scale = newScale;
    this.onScaleChange(this.scale);
    this.saveViewport(); // for saving to localstorage
    this.clearCanvas();
  }

  onScaleChange(scale: number) {
    this.onScaleChangeCallback?.(scale);
  }

  //----------------------------Panning and Zooming-----------------------------------------

  // Builds a per-room storage key so switching rooms doesn't leak one room's saved camera position into another's
  private viewportStorageKey(): string {
    return `${VIEWPORT_SECRET_KEY}${this.roomId}`;
  }

  // Debounced write of panX/panY/scale to localStorage — only persists once pan/zoom activity pauses for 150ms
  private saveViewport() {
    if (this.saveViewportTimeout) clearTimeout(this.saveViewportTimeout); // cancel any pending save
    this.saveViewportTimeout = setTimeout(() => {
      // schedule a new one, remember its handle
      try {
        localStorage.setItem(
          this.viewportStorageKey(),
          JSON.stringify({
            panX: this.panX,
            panY: this.panY,
            scale: this.scale,
          })
        );
      } catch (e) {
        console.error("Error saving viewport to localStorage:", e);
      }
    }, 150);
  }

  // -------------------------- For selection logic--------------------------------------------

  // Other users' pointers: an arrow + a name label at a fixed SCREEN size, so they don't grow or
  // shrink with zoom. The transform is reset to identity and the world→screen conversion is done
  // once here. (CollabyDraw keeps the pan/zoom transform AND converts, so its cursors land in the
  // wrong place whenever you're zoomed or panned.)
  private drawRemoteCursors() {
    if (this.remoteCursors.size === 0) return;
    const ctx = this.ctx;
    ctx.save();
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      // every context property used here is set explicitly: never inherit a shape's leftovers
      ctx.setLineDash([]);
      ctx.lineJoin = "round";
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.font = "600 12px sans-serif";

      this.remoteCursors.forEach((c) => {
        const sx = c.x * this.scale + this.panX;
        const sy = c.y * this.scale + this.panY;
        const colour = getUserColour(c.userId);

        // arrow (CollabyDraw's shape): white outline first, then the colour on top
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx, sy + 14);
        ctx.lineTo(sx + 4, sy + 9);
        ctx.lineTo(sx + 11, sy + 8);
        ctx.closePath();
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
        ctx.fillStyle = colour;
        ctx.fill();

        // name label, below and to the right of the arrow tip
        const name =
          c.name.length > CURSOR_NAME_MAX
            ? c.name.slice(0, CURSOR_NAME_MAX - 1) + "…"
            : c.name;
        const padX = 6;
        const boxX = sx + 8;
        const boxY = sy + 16;
        const boxW = ctx.measureText(name).width + padX * 2;
        const boxH = 20;

        ctx.beginPath();
        ctx.roundRect(boxX, boxY, boxW, boxH, 6);
        ctx.fillStyle = colour;
        ctx.fill();
        ctx.fillStyle = "#111111"; // dark text: the colours are all light (70% lightness)
        ctx.fillText(name, boxX + padX, boxY + 14);
      });
    } finally {
      ctx.restore(); // pan/zoom transform back for whatever draws next
    }
  }

  // Styled after Excalidraw's selection UI: a solid indigo outline sitting a small gap
  // outside the shape (not flush against it), white-filled handles with a rounded square
  // for resize corners and a plain circle for rotate, both stroked in the same indigo.
  private drawSelectionOutline(shape: Shape, withHandles = true) {
    const box = SelectionLogic.getPaddedBox(
      SelectionLogic.getBoundingBox(shape),
      SELECTION_PADDING / this.scale
    );
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    this.ctx.save();
    this.ctx.translate(cx, cy);
    this.ctx.rotate(shape.rotation);
    this.ctx.translate(-cx, -cy);

    this.ctx.lineWidth = 1 / this.scale;
    this.ctx.strokeStyle = SELECTION_COLOR;
    this.ctx.strokeRect(box.x, box.y, box.width, box.height);
    if (!withHandles) {
      this.ctx.restore();
      return;
    }

    const handleSize = HANDLE_SCREEN_SIZE / this.scale;
    const handleRadius = 2 / this.scale;
    this.ctx.fillStyle = "white";
    this.ctx.strokeStyle = SELECTION_COLOR;
    Object.values(SelectionLogic.getHandlePositions(box)).forEach((h) => {
      const hx = h.x - handleSize / 2;
      const hy = h.y - handleSize / 2;
      if (this.ctx.roundRect) {
        this.ctx.beginPath();
        this.ctx.roundRect(hx, hy, handleSize, handleSize, handleRadius);
        this.ctx.fill();
        this.ctx.stroke();
      } else {
        this.ctx.fillRect(hx, hy, handleSize, handleSize);
        this.ctx.strokeRect(hx, hy, handleSize, handleSize);
      }
    });

    const rotateHandle = SelectionLogic.getRotateHandlePosition(
      box,
      ROTATE_HANDLE_OFFSET / this.scale
    );
    this.ctx.beginPath();
    this.ctx.arc(
      rotateHandle.x,
      rotateHandle.y,
      handleSize / 2,
      0,
      Math.PI * 2
    );
    this.ctx.fillStyle = "white";
    this.ctx.fill();
    this.ctx.strokeStyle = SELECTION_COLOR;
    this.ctx.stroke();

    this.ctx.restore();
  }

  //-------------------------------Eraser------------------------------

  // mousemove only fires every so often, so a fast drag can jump clean over a thin shape.
  // Walk the straight line from the last position to this one, checking along the way.
  private markAlongPath(toX: number, toY: number) {
    const tolerance = ERASER_TOLERANCE / this.scale;
    const fromX = this.startX;
    const fromY = this.startY;
    const distance = Math.hypot(toX - fromX, toY - fromY);
    const steps = Math.max(1, Math.ceil(distance / tolerance));
    let markedAny = false;

    for (let i = 1; i <= steps; i++) {
      const x = fromX + ((toX - fromX) * i) / steps;
      const y = fromY + ((toY - fromY) * i) / steps;
      // backward = topmost first; skipping marked shapes lets a drag reach whatever is underneath
      for (let j = this.existingShapes.length - 1; j >= 0; j--) {
        const shape = this.existingShapes[j];
        if (this.eraserMarkedIds.has(shape.id)) continue;
        if (EraserLogic.isPointOnShape(shape, x, y, tolerance)) {
          this.eraserMarkedIds.add(shape.id);
          markedAny = true;
          break;
        }
      }
    }

    this.startX = toX;
    this.startY = toY;
    if (markedAny) this.clearCanvas();
  }
  // Runs on window, not the canvas, so releasing over the toolbar still finishes the erase.
  finishErasing = () => {
    if (this.selectedTool !== "eraser") return;
    this.clicked = false;
    if (this.eraserMarkedIds.size === 0) return;

    this.existingShapes = this.existingShapes.filter(
      (shape) => !this.eraserMarkedIds.has(shape.id)
    );
    this.eraserMarkedIds.forEach((shapeId) => {
      this.send({
        type: "shape_delete",
        shapeId,
        roomId: this.roomId,
      });
    });
    this.eraserMarkedIds.clear();
    this.clearCanvas();
  };

  //---------------------window resizing------------------------
  resizeHandler = () => {
    if (this.destroyed) return;
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
    this.clearCanvas();
  };

  //-------------------------------TextBox------------------------------

  // The authoritative size for a text shape — computed from the same canvas context/font
  // that will actually draw it, so it can never depend on DOM layout timing the way reading
  // a live <textarea>'s offsetWidth/offsetHeight can (that can read back 0 in edge cases,
  // e.g. a backgrounded tab, producing an unselectable zero-area shape).
  private measureText(text: string, fontSize: number, family: FontFamily) {
    this.ctx.save();
    this.ctx.font = `${fontSize}px ${FONT_FAMILIES[family].css}`;
    const lines = text.split("\n");
    const width = Math.max(...lines.map((l) => this.ctx.measureText(l).width));
    this.ctx.restore();
    return { width, height: lines.length * fontSize * LINE_HEIGHT };
  }

  // Text editing, modelled on tldraw's text tool:
  //  - the text is treated as a selected shape from the first keystroke: the tool switches to "select"
  //    right away and the normal selection box (no handles) follows the text as it grows; the textarea
  //    itself has no border — it just sits exactly on top of where the canvas will draw the text
  //  - a new text box is anchored by alignment like tldraw's createTextShape: the click is the
  //    vertical middle of the first line, and the left edge / centre / right edge horizontally
  //  - Escape and Ctrl/Cmd+Enter both finish and keep the text; empty text is deleted
  //  - when it's done the text stays selected (and a canvas click that ended it is then handled normally,
  //    see the top of mouseDownHandler)
  private textEditing(worldX: number, worldY: number, existing?: TextShape) {
    const textArea = document.createElement("textarea");
    this.enableTextArea = textArea;
    this.editingShapeId = existing?.id ?? null;
    this.clicked = false; // the click that opened the editor must not start a drag/marquee

    // like tldraw: editing happens inside the select tool, so the toolbar shows Select while typing
    if (this.selectedTool !== "select") {
      this.selectedTool = "select";
      this.onToolChange?.("select");
    }
    this.selectedShapeIndex = null; // the live editing box is drawn instead of the old outline
    this.activeHandle = null;
    this.isDraggingShape = false;

    Object.assign(textArea.style, {
      position: "absolute",
      // the transform below is relative to the element's *static* position, which (being
      // appended after the full-height canvas) is the bottom-left of the container —
      // anchor to the container's top-left instead so the transform lands where you clicked
      top: "0",
      left: "0",
      margin: "0",
      padding: "0",
      border: "0",
      boxSizing: "content-box",
      outline: "0",
      resize: "none",
      background: "transparent",
      overflow: "hidden",
      scrollbarWidth: "none",
      whiteSpace: "pre",
      zIndex: "100",
    });
    textArea.wrap = "off";
    textArea.spellcheck = false;
    textArea.autocomplete = "off";

    this.editingFontSize = existing?.fontSize ?? this.currentFontSize;
    this.editingFontFamily = existing?.fontFamily ?? this.currentFontFamily;
    this.editingTextAlign = existing?.textAlign ?? this.currentTextAlign;
    this.editingStrokeColour = existing?.strokeColour ?? this.currentStrokeColour;

    // fraction of the width that sits left of the anchor point, per alignment
    const alignFactor = (a: TextAlign) => (a === "left" ? 0 : a === "center" ? 0.5 : 1);

    // The anchor is the point that stays put while the text grows: left edge for left-aligned,
    // centre for centred, right edge for right-aligned (tldraw's onBeforeUpdate does the same).
    let anchorX: number;
    let top: number;
    if (existing) {
      anchorX = existing.x + alignFactor(this.editingTextAlign) * existing.width;
      top = existing.y;
    } else {
      anchorX = worldX;
      top = worldY - (this.editingFontSize * LINE_HEIGHT) / 2; // click = middle of the first line
    }
    let lastAlign = this.editingTextAlign;

    this.canvas.parentElement?.appendChild(textArea);
    if (existing) textArea.value = existing.text;

    // Sizes come from measureText — the same canvas measurement save() stores — so the textarea,
    // the live selection box and the final shape all agree exactly.
    const layout = () => {
      // an alignment change re-aligns the text inside the box without moving the box (like tldraw)
      if (this.editingTextAlign !== lastAlign && this.editingBox) {
        anchorX = this.editingBox.x + alignFactor(this.editingTextAlign) * this.editingBox.width;
        lastAlign = this.editingTextAlign;
      }
      const { width, height } = this.measureText(
        textArea.value || " ",
        this.editingFontSize,
        this.editingFontFamily
      );
      const x = anchorX - alignFactor(this.editingTextAlign) * width;
      this.editingBox = { x, y: top, width, height };

      // TEXT_CARET_ROOM spare px so the caret at a line's end isn't clipped by overflow:hidden; it
      // goes on the side the text grows towards, and the box shifts left by the left part of it
      const padLeft = TEXT_CARET_ROOM * alignFactor(this.editingTextAlign);
      textArea.style.paddingLeft = `${padLeft}px`;
      textArea.style.paddingRight = `${TEXT_CARET_ROOM - padLeft}px`;
      textArea.style.width = `${width * this.scale}px`;
      textArea.style.height = `${height * this.scale}px`;
      textArea.style.transform = `translate(${x * this.scale + this.panX - padLeft}px, ${top * this.scale + this.panY}px)`;
      this.clearCanvas(); // redraws the live selection box
    };

    this.updateEditorFont = () => {
      textArea.style.font = `${this.editingFontSize * this.scale}px/${LINE_HEIGHT} ${FONT_FAMILIES[this.editingFontFamily].css}`;
      textArea.style.textAlign = this.editingTextAlign;
      textArea.style.color = this.editingStrokeColour;
      textArea.style.caretColor = this.editingStrokeColour;
      layout();
    };
    this.updateEditorFont();
    this.syncPanel();
    textArea.addEventListener("input", layout);

    setTimeout(() => {
      textArea.focus();
      if (existing) textArea.select();
    }, 0);

    let saved = false;
    const save = () => {
      if (saved) return;
      saved = true;
      const text = textArea.value.trimEnd(); // tldraw trims the end only, so leading indentation survives
      const box = this.editingBox;
      this.enableTextArea = null;
      this.updateEditorFont = null;
      this.finishTextEditing = null;
      this.editingShapeId = null;
      this.editingBox = null;
      textArea.remove();
      if (!box) {
        this.clearCanvas();
        return;
      }
      // final size for the trimmed text, re-anchored the same way as while typing
      const { width, height } = this.measureText(
        text || " ",
        this.editingFontSize,
        this.editingFontFamily
      );
      const x = anchorX - alignFactor(this.editingTextAlign) * width;

      if (existing) {
        const i = this.existingShapes.findIndex((s) => s.id === existing.id);
        if (i === -1) {
          // shape vanished mid-edit (e.g. deleted by another client) — nothing to update
          this.clearCanvas();
          return;
        }
        if (!text) {
          this.existingShapes.splice(i, 1);
          this.send({
            type: "shape_delete",
            shapeId: existing.id,
            roomId: this.roomId,
          });
        } else {
          const updated: Shape = {
            ...existing,
            x,
            y: top,
            text,
            strokeColour: this.editingStrokeColour,
            fontFamily: this.editingFontFamily,
            fontSize: this.editingFontSize,
            textAlign: this.editingTextAlign,
            width,
            height,
          };
          this.existingShapes[i] = updated;
          this.selectedShapeIndex = i; // stays selected after editing, like tldraw
          this.send({
            type: "shape_update",
            shapeId: updated.id,
            message: JSON.stringify({ shape: updated }),
            roomId: this.roomId,
          });
        }
        this.clearCanvas();
        return;
      }

      if (!text) {
        this.clearCanvas();
        return;
      }

      const shape: Shape = {
        id: crypto.randomUUID(),
        rotation: 0,
        strokeColour: this.editingStrokeColour,
        type: "text",
        x,
        y: top,
        text,
        fontSize: this.editingFontSize,
        fontFamily: this.editingFontFamily,
        textAlign: this.editingTextAlign,
        width,
        height,
      };
      this.existingShapes.push(shape);
      this.selectedShapeIndex = this.existingShapes.length - 1; // stays selected, like tldraw
      this.send({
        type: "chat",
        shapeId: shape.id,
        message: JSON.stringify({ shape }),
        roomId: this.roomId,
      });
      this.clearCanvas();
    };
    this.finishTextEditing = save;

    textArea.addEventListener("blur", save);
    textArea.addEventListener("keydown", (e) => {
      // tldraw: Escape and Ctrl/Cmd+Enter both finish editing and keep the text
      if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        save();
      }
    });
  }

  //-----------------------------for panel(where diffrent stroke, colours, and text styles will be stored)-------------
  private syncPanel() {
    let state: PanelState | null = null;
    if (this.enableTextArea) {
      state = {
        strokeColor: this.editingStrokeColour,
        text: {
          fontFamily: this.editingFontFamily,
          fontSize: this.editingFontSize,
          textAlign: this.editingTextAlign,
        },
      };
    } else if (this.selectedShapeIndex !== null) {
      const s = this.existingShapes[this.selectedShapeIndex];
      if (s) {
        const hasBg =
          s.type === "rect" ||
          s.type === "circle" ||
          s.type === "triangle" ||
          s.type === "diamond" ||
          s.type === "pencil";
        state = {
          strokeColor: s.strokeColour ?? DEFAULT_STROKE_COLOUR,
          strokeWidth:
            s.type !== "text"
              ? (s.strokeWidth ?? DEFAULT_STROKE_WIDTH)
              : undefined,
          strokeStyle:
            s.type !== "text"
              ? (s.strokeStyle ?? DEFAULT_STROKE_STYLE)
              : undefined,
          bgFill: hasBg ? (s.bgFill ?? DEFAULT_BG_FILL) : undefined,
          strokeEdge:
            s.type === "rect" || s.type === "triangle" || s.type === "diamond"
              ? (s.strokeEdge ?? DEFAULT_STROKE_EDGE)
              : undefined,
          sloppiness: isRoughShape(s)
            ? (s.sloppiness ?? DEFAULT_SLOPPINESS)
            : undefined,
          text:
            s.type === "text"
              ? {
                  fontFamily: s.fontFamily ?? DEFAULT_FONT_FAMILY,
                  fontSize: s.fontSize ?? DEFAULT_FONT_SIZE,
                  textAlign: s.textAlign ?? DEFAULT_TEXT_ALIGN,
                }
              : undefined,
        };
      }
    }
    const key = JSON.stringify(state);
    if (key === this.lastPanelKey) return;
    this.lastPanelKey = key;
    this.onPanelChange?.(state);
  }

  //-------------------------FontFamily----------------------------
  setFontFamily(family: FontFamily) {
    this.currentFontFamily = family;

    if (this.enableTextArea) {
      this.editingFontFamily = family;
      this.updateEditorFont?.();
      this.syncPanel();
      return;
    }

    if (this.selectedShapeIndex !== null) {
      const i = this.selectedShapeIndex;
      const s = this.existingShapes[i];
      if (s.type === "text") {
        const updated: TextShape = { ...s, fontFamily: family };
        this.existingShapes[i] = updated;
        this.send({
          type: "shape_update",
          shapeId: updated.id,
          message: JSON.stringify({ shape: updated }),
          roomId: this.roomId,
        });
      }
    }
    this.clearCanvas();
  }

  setFontSize(size: number) {
    this.currentFontSize = size;

    if (this.enableTextArea) {
      this.editingFontSize = size;
      this.updateEditorFont?.();
      this.syncPanel();
      return;
    }

    if (this.selectedShapeIndex !== null) {
      const i = this.selectedShapeIndex;
      const s = this.existingShapes[i];
      if (s.type === "text") {
        const { width, height } = this.measureText(
          s.text,
          size,
          s.fontFamily ?? DEFAULT_FONT_FAMILY
        );
        const updated: TextShape = { ...s, fontSize: size, width, height };

        this.existingShapes[i] = updated;
        this.send({
          type: "shape_update",
          shapeId: updated.id,
          message: JSON.stringify({ shape: updated }),
          roomId: this.roomId,
        });
      }
    }
    this.clearCanvas();
  }

  setTextAlign(align: TextAlign) {
    this.currentTextAlign = align;

    if (this.enableTextArea) {
      this.editingTextAlign = align;
      this.updateEditorFont?.();
      this.syncPanel();
      return;
    }

    if (this.selectedShapeIndex !== null) {
      const i = this.selectedShapeIndex;
      const s = this.existingShapes[i];
      if (s.type === "text") {
        const updated: TextShape = { ...s, textAlign: align };
        this.existingShapes[i] = updated;
        this.send({
          type: "shape_update",
          shapeId: updated.id,
          message: JSON.stringify({ shape: updated }),
          roomId: this.roomId,
        });
      }
    }
    this.clearCanvas();
  }
  setStrokeColour(colour: string) {
    this.currentStrokeColour = colour;

    if (this.enableTextArea) {
      this.editingStrokeColour = colour;
      this.updateEditorFont?.();
      this.syncPanel();
      return;
    }

    if (this.selectedShapeIndex !== null) {
      const i = this.selectedShapeIndex;
      const updated = { ...this.existingShapes[i], strokeColour: colour };
      this.existingShapes[i] = updated;
      this.send({
        type: "shape_update",
        shapeId: updated.id,
        message: JSON.stringify({ shape: updated }),
        roomId: this.roomId,
      });
    }
    this.clearCanvas();
  }

  setStrokeWidth(width: number) {
    this.currentStrokeWidth = width;

    if (this.selectedShapeIndex !== null) {
      const i = this.selectedShapeIndex;
      const s = this.existingShapes[i];
      if (s.type !== "text") {
        const updated = { ...s, strokeWidth: width };
        this.existingShapes[i] = updated;
        this.send({
          type: "shape_update",
          shapeId: updated.id,
          message: JSON.stringify({ shape: updated }),
          roomId: this.roomId,
        });
      }
    }
    this.clearCanvas();
  }
  setStrokeStyle(style: StrokeStyle) {
    this.currentStrokeStyle = style;

    if (this.selectedShapeIndex !== null) {
      const i = this.selectedShapeIndex;
      const s = this.existingShapes[i];
      if (s.type !== "text") {
        const updated = { ...s, strokeStyle: style };
        this.existingShapes[i] = updated;
        this.send({
          type: "shape_update",
          shapeId: updated.id,
          message: JSON.stringify({ shape: updated }),
          roomId: this.roomId,
        });
      }
    }
    this.clearCanvas();
  }

  //-------------for background fill-------------
  setBgFill(fill: string) {
    this.currentBgFill = fill;

    if (this.selectedShapeIndex !== null) {
      const i = this.selectedShapeIndex;
      const s = this.existingShapes[i];
      if (
        s.type === "rect" ||
        s.type === "circle" ||
        s.type === "triangle" ||
        s.type === "diamond" ||
        s.type === "pencil"
      ) {
        const updated = { ...s, bgFill: fill };
        this.existingShapes[i] = updated;
        this.send({
          type: "shape_update",
          shapeId: updated.id,
          message: JSON.stringify({ shape: updated }),
          roomId: this.roomId,
        });
      }
    }
    this.clearCanvas();
  }

  setStrokeEdge(edge: StrokeEdge) {
    this.currentStrokeEdge = edge;
    if (this.selectedShapeIndex !== null) {
      const i = this.selectedShapeIndex;
      const s = this.existingShapes[i];
      if (s.type === "rect" || s.type === "triangle" || s.type === "diamond") {
        const updated = { ...s, strokeEdge: edge };
        this.existingShapes[i] = updated;
        this.send({
          type: "shape_update",
          shapeId: updated.id,
          message: JSON.stringify({ shape: updated }),
          roomId: this.roomId,
        });
      }
    }
    this.clearCanvas();
  }

  //-------------------------Sloppiness----------------------------
  setSloppiness(sloppiness: Sloppiness) {
    this.currentSloppiness = sloppiness;
    if (this.selectedShapeIndex !== null) {
      const i = this.selectedShapeIndex;
      const s = this.existingShapes[i];
      if (s && isRoughShape(s)) {
        // shapes created before this feature have no seed; give them one the first time
        // they go sketchy, then keep it forever so their wobble never changes
        const updated = { ...s, sloppiness, seed: s.seed || rough.newSeed() };
        this.existingShapes[i] = updated;
        this.send({
          type: "shape_update",
          shapeId: updated.id,
          message: JSON.stringify({ shape: updated }),
          roomId: this.roomId,
        });
      }
    }
    this.clearCanvas();
  }

  //-----FOR Diamond Edge----------
  // cot(half the interior angle at `corner`) — arcTo's real tangent distance from a corner
  // along an adjacent edge is `radius * this factor`, NOT just `radius` (that only holds at
  // exactly 90°; an acute corner needs a much longer pull-back, an obtuse one a shorter one).
  private cornerTangentFactor(
    prev: { x: number; y: number },
    corner: { x: number; y: number },
    next: { x: number; y: number }
  ) {
    const v1x = prev.x - corner.x,
      v1y = prev.y - corner.y;
    const v2x = next.x - corner.x,
      v2y = next.y - corner.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 === 0 || len2 === 0) return { factor: 0, len1, len2 };
    const cosAngle = Math.max(
      -1,
      Math.min(1, (v1x * v2x + v1y * v2y) / (len1 * len2))
    );
    const tanHalf = Math.tan(Math.acos(cosAngle) / 2);
    return { factor: tanHalf > 0 ? 1 / tanHalf : 0, len1, len2 };
  }

  // clamp so no corner's rounding reaches past the midpoint of either adjacent edge —
  // without this, an acute corner (e.g. a wide diamond's left/right points) can demand a
  // tangent distance longer than the edge itself
  private clampPolygonRadius(
    vertices: { x: number; y: number }[],
    radius: number
  ) {
    const n = vertices.length;
    if (radius <= 0 || n < 3) return Math.max(0, radius);
    let safeRadius = radius;
    for (let i = 0; i < n; i++) {
      const { factor, len1, len2 } = this.cornerTangentFactor(
        vertices[(i - 1 + n) % n],
        vertices[i],
        vertices[(i + 1) % n]
      );
      if (factor > 0) {
        safeRadius = Math.min(safeRadius, Math.min(len1, len2) / 2 / factor);
      }
    }
    return Math.max(0, safeRadius);
  }

  // Rough-mode counterpart of tracePolygonPath: roughjs can't use arcTo, so each corner becomes a
  // Q curve (CollabyDraw's rect technique, generalized to N vertices). Pulls back `radius * factor`
  // from each corner — the same tangent distance arcTo uses — so rounding size matches architect mode.
  private roundedPolygonSvgPath(
    vertices: { x: number; y: number }[],
    radius: number
  ): string {
    const n = vertices.length;
    const r = this.clampPolygonRadius(vertices, radius);
    const parts: string[] = [];
    for (let i = 0; i < n; i++) {
      const prev = vertices[(i - 1 + n) % n];
      const cur = vertices[i];
      const next = vertices[(i + 1) % n];
      const { factor, len1, len2 } = this.cornerTangentFactor(prev, cur, next);
      const d = r * factor;
      const t1 = len1 === 0 ? 0 : d / len1;
      const t2 = len2 === 0 ? 0 : d / len2;
      const inX = cur.x + (prev.x - cur.x) * t1;
      const inY = cur.y + (prev.y - cur.y) * t1;
      const outX = cur.x + (next.x - cur.x) * t2;
      const outY = cur.y + (next.y - cur.y) * t2;
      parts.push(
        `${i === 0 ? "M" : "L"} ${inX} ${inY} Q ${cur.x} ${cur.y} ${outX} ${outY}`
      );
    }
    return parts.join(" ") + " Z";
  }

  private tracePolygonPath(
    vertices: { x: number; y: number }[],
    radius: number
  ) {
    const n = vertices.length;
    radius = this.clampPolygonRadius(vertices, radius);

    if (radius <= 0) {
      this.ctx.moveTo(vertices[0].x, vertices[0].y);
      for (let i = 1; i < vertices.length; i++) {
        this.ctx.lineTo(vertices[i].x, vertices[i].y);
      }
      this.ctx.closePath();
      return;
    }
    const last = vertices[n - 1];
    const first = vertices[0];
    const edgeLen = Math.hypot(first.x - last.x, first.y - last.y);
    const { factor: lastFactor } = this.cornerTangentFactor(
      vertices[(n - 2 + n) % n],
      last,
      first
    );
    const startDist = Math.min(radius * lastFactor, edgeLen);
    const startX = last.x + ((first.x - last.x) * startDist) / edgeLen;
    const startY = last.y + ((first.y - last.y) * startDist) / edgeLen;
    this.ctx.moveTo(startX, startY);
    for (let i = 0; i < n; i++) {
      const current = vertices[i];
      const next = vertices[(i + 1) % n];
      this.ctx.arcTo(current.x, current.y, next.x, next.y, radius);
    }
    this.ctx.lineTo(startX, startY);
    this.ctx.closePath();
  }

  private getRoughOptions(
    shape: RoughShape,
    box: { width: number; height: number }
  ): Options {
    const strokeWidth = shape.strokeWidth ?? DEFAULT_STROKE_WIDTH;
    const strokeStyle = shape.strokeStyle ?? DEFAULT_STROKE_STYLE;
    const sloppiness = shape.sloppiness ?? DEFAULT_SLOPPINESS;
    const bg =
      "bgFill" in shape ? (shape.bgFill ?? DEFAULT_BG_FILL) : undefined;

    let roughness = SLOPPINESS_ROUGHNESS[sloppiness];
    const maxSize = Math.max(box.width, box.height);
    const minSize = Math.min(box.width, box.height);
    const isLinear = shape.type === "line" || shape.type === "arrow";
    if (!((minSize >= 20 && maxSize >= 50) || (isLinear && maxSize >= 50))) {
      roughness = Math.min(roughness / (maxSize < 10 ? 3 : 2), 2.5);
    }

    return {
      seed: shape.seed || 1, // never 0/undefined: roughjs treats that as "random every draw"
      roughness,
      stroke: shape.strokeColour ?? DEFAULT_STROKE_COLOUR, // roughjs defaults to #000, invisible on your black canvas
      strokeWidth: strokeStyle !== "solid" ? strokeWidth + 0.5 : strokeWidth,
      strokeLineDash:
        strokeStyle === "dashed"
          ? [strokeWidth * 8, strokeWidth * 2]
          : strokeStyle === "dotted"
            ? [strokeWidth, strokeWidth * 2]
            : undefined, // same dash formula drawShape already uses
      disableMultiStroke: strokeStyle !== "solid", // a double stroke makes dashes overlap
      fill: bg && bg !== BG_FILLS[0] ? bg : undefined, // transparent → no fill pass at all
      fillStyle: "solid", // IMPORTANT: roughjs defaults to "hachure" (Fill Style is still deferred)
      preserveVertices: sloppiness !== "cartoonist",
      ...(shape.type === "circle" ? { curveFitting: 1 } : {}),
    };
  }

  // private send(msg: OutgoingMessage) {
  //   if (this.socket?.readyState === WebSocket.OPEN) {
  //     this.socket.send(JSON.stringify(msg));
  //   } else {
  //     console.warn(
  //       `Socket not open, dropped ${msg.type} for shape ${msg.shapeId}`
  //     );
  //   }
  // }
  private send(msg: OutgoingMessage) {
    if (this.isStandalone) {
      this.saveShapeToStorage();
      return;
    }
    this.messageQueue.enqueue(msg);
    this.flushQueue();
  }

  private saveShapeToStorage() {
    try {
      localStorage.setItem(
        CANVAS_STORAGE_KEY,
        JSON.stringify(this.existingShapes)
      );
    } catch (e) {
      console.error("Error saving shapes to localStorage:", e);
    }
  }

  private flushQueue() {
    if (!this.isSynced) return;
    this.messageQueue.flush((msg) => {
      if (this.socket?.readyState !== WebSocket.OPEN) return false;
      this.socket.send(JSON.stringify(msg));
      return true;
    });
  }

  //----Live Preview----------
  private sendPreview(shape: Shape) {
    if(this.isStandalone || !this.isSynced) return;
    this.pendingPreview = shape;
    if(this.previewTimer !== null) return;

    this.previewTimer = setTimeout(() => {
      this.previewTimer = null;
      const latest =  this.pendingPreview;
      this.pendingPreview = null;
      if(!latest || this.socket?.readyState !== WebSocket.OPEN) return;

      const msg: PreviewMessage = {
        type: "shape_preview",
        shapeId: latest.id,
        message: JSON.stringify({ shape: latest }),
        roomId: this.roomId,
        clientId: this.cleintId,
      };
      this.socket.send(JSON.stringify(msg));
    }, PREVIEW_THROTTLE_MS);
  }

  private cancelPreview() {
    if(this.previewTimer !== null) clearTimeout(this.previewTimer);
    this.previewTimer = null;
    this.pendingPreview = null;
  }

  //----Live cursors----------
  // Same newest-wins throttle as sendPreview: at most one message per CURSOR_THROTTLE_MS,
  // always carrying the latest position. Dropped (never queued) if the socket isn't open.
  private sendCursor(x: number, y: number) {
    if (this.isStandalone || !this.isSynced) return;
    this.pendingCursor = { x, y };
    if (this.cursorTimer !== null) return;

    this.cursorTimer = setTimeout(() => {
      this.cursorTimer = null;
      const latest = this.pendingCursor;
      this.pendingCursor = null;
      if (!latest || this.socket?.readyState !== WebSocket.OPEN) return;
      this.socket.send(
        JSON.stringify({ type: "cursor_move", roomId: this.roomId, x: latest.x, y: latest.y })
      );
    }, CURSOR_THROTTLE_MS);
  }

  // The pointer left the canvas (out of the window, or onto the toolbar/panel, which sit on top of
  // it): hide our cursor for others instead of leaving it frozen at the edge. It comes back on the
  // next mousemove over the canvas.
  mouseLeaveHandler = () => {
    if (this.cursorTimer !== null) clearTimeout(this.cursorTimer);
    this.cursorTimer = null;
    this.pendingCursor = null; // a queued move must not bring the cursor back after the leave
    if (this.isStandalone || !this.isSynced || this.socket?.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify({ type: "cursor_leave", roomId: this.roomId }));
  };

  private connectWebSocket() {
    if (this.isStandalone || !this.token) return;
    // Don't open a second socket if one is already connecting or open
    if (
      this.socket &&
      (this.socket.readyState === WebSocket.CONNECTING ||
        this.socket.readyState === WebSocket.OPEN)
    ) {
      return;
    }
    const url = `${WS_URL}?token=${encodeURIComponent(this.token)}`;
    this.socket = new WebSocket(url);

    this.socket.onopen = () => {
      this.isConnected = true;
      this.onConnectionChange?.(true);
      // Each new socket must join the room again
      this.socket?.send(
        JSON.stringify({
          type: "join_room",
          roomId: this.roomId,
          shareId: this.shareId,
          clientId: this.cleintId, // the server keys this tab's cursor by it
        })
      );
    };
    this.socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.type == "chat") {
        const parsedShape = JSON.parse(message.message);
        const hadPreview = this.remotePreviews.delete(parsedShape.shape.id);
        // the server echoes our own new shapes back to us too, and we already pushed
        // them locally when creating — skip anything we already have by id
        if (
          isKnownShape(parsedShape.shape) &&
          !this.existingShapes.some((s) => s.id === parsedShape.shape.id)
        ) {
          this.existingShapes.push(parsedShape.shape);
          this.clearCanvas();
        } else if(hadPreview) {
          this.clearCanvas();
        }
      } else if (message.type === "shape_update") {
        const parsed = JSON.parse(message.message);
        // the final position arrived, so the live preview of this drag is done
        const hadPreview = this.remotePreviews.delete(message.shapeId);
        let redrawn = false;
        if (isKnownShape(parsed.shape)) {
          const index = this.existingShapes.findIndex(
            (s) => s.id === message.shapeId
          );
          if (index !== -1) {
            this.existingShapes[index] = parsed.shape;
            this.clearCanvas();
            redrawn = true;
          }
        }
        // shape no longer here (deleted locally): still redraw so the leftover preview disappears
        if (hadPreview && !redrawn) this.clearCanvas();
      } else if (message.type === "shape_delete") {
        // outside the index check: a preview of a shape we don't have must go too
        const hadPreview = this.remotePreviews.delete(message.shapeId);
        const index = this.existingShapes.findIndex(
          (s) => s.id === message.shapeId
        );
        if (index === -1 && hadPreview) this.clearCanvas();
        if (index !== -1) {
          this.existingShapes.splice(index, 1);
          if (this.selectedShapeIndex === index) {
            this.selectedShapeIndex = null;
          } else if (
            this.selectedShapeIndex !== null &&
            this.selectedShapeIndex > index
          ) {
            // keep pointing at the same shape after the splice shifts everything after it down by one
            this.selectedShapeIndex -= 1;
          }
          this.clearCanvas();
        }
      } else if(message.type === "shape_preview") {
        const parsed = JSON.parse(message.message);
        const selected = this.selectedShapeIndex !== null ? this.existingShapes[this.selectedShapeIndex]: null;
        const iAmDragging = this.clicked && selected?.id === message.shapeId;
        if(message.clientId !== this.cleintId &&
        !iAmDragging && isKnownShape(parsed.shape)
        ) {
          this.remotePreviews.set(message.shapeId, { shape: parsed.shape, receivedAt: Date.now( )})
          // batched to one redraw per frame; skipped while we draw a new shape (see requestRedraw)
          this.requestRedraw();
        }
      } else if (message.type === "cursor_move") {
        if (
          message.clientId !== this.cleintId && // our own echo
          Number.isFinite(message.x) &&
          Number.isFinite(message.y)
        ) {
          this.remoteCursors.set(message.clientId, {
            x: message.x,
            y: message.y,
            userId: String(message.userId ?? ""),
            name: String(message.name ?? "Anonymous"),
          });
          this.requestRedraw();
        }
      } else if (message.type === "cursor_leave") {
        if (this.remoteCursors.delete(message.clientId)) this.requestRedraw();
      } else if (message.type === "existing_shapes") {
        const serverShapes = (message.messages as StoredShapeRow[])
          .map(toShape)
          .filter(isKnownShape);
        const shapes = this.applyPending(serverShapes);

        const selectedId =
          this.selectedShapeIndex !== null
            ? (this.existingShapes[this.selectedShapeIndex]?.id ?? null)
            : null;

        this.existingShapes = shapes;
        this.remotePreviews.clear(); // a fresh sync: any preview from before it is out of date
        this.remoteCursors.clear(); // likewise; each cursor comes back on that user's next move

        const newIndex = selectedId
          ? shapes.findIndex((s) => s.id === selectedId)
          : -1;
        this.selectedShapeIndex = newIndex === -1 ? null : newIndex;
        if (this.selectedShapeIndex === null) {
          this.activeHandle = null;
          this.isDraggingShape = false;
        }

        this.eraserMarkedIds.clear();
        this.syncPanel();
        this.clearCanvas();

        this.isSynced = true;
        this.flushQueue();
      } else if (
        message.type === "access_denied" ||
        message.type === "access_revoked"
      ) {
        // not allowed in (no/old link) or the owner stopped the session: unsent strokes are
        // thrown away, the socket is closed for good, and React shows why
        this.accessLost = true;
        this.messageQueue.clear();
        this.socket?.close();
        this.onAccessLost?.(
          message.type === "access_revoked" ? "revoked" : "denied"
        );
      }
    };
    this.socket.onclose = (e) => {
      this.isConnected = false;
      this.isSynced = false;
      this.onConnectionChange?.(false);
      // no updates can arrive to remove previews while disconnected, so drop them now
      this.remotePreviews.clear();
      this.remoteCursors.clear(); // no cursor_leave can reach us while disconnected
      if (this.destroyed) return;
      if (this.accessLost) return; // reconnecting would only be refused again

      if (e.code === 1008) {
        console.warn("WebSocket rejected: not authenticated");
        this.onAuthError?.();
        return;
      }

      console.warn("WebSocket closed:", e);
      setTimeout(() => this.connectWebSocket(), 2000);
    };
    this.socket.onerror = (err) => {
      this.isConnected = false;
      this.onConnectionChange?.(false);
      console.error("WebSocket error:", err);
    };
  }

  // Apply unsent queued changes on top of a shape list (safe to run more than once)
  private applyPending(shapes: Shape[]): Shape[] {
    const result = [...shapes];
    for (const msg of this.messageQueue.getAll()) {
      const index = result.findIndex((s) => s.id === msg.shapeId);

      if (msg.type === "shape_delete") {
        if (index !== -1) result.splice(index, 1);
        continue;
      }

      let shape: unknown;
      try {
        shape = JSON.parse(msg.message).shape;
      } catch {
        continue;
      }
      if (!isKnownShape(shape)) continue;

      if (index !== -1) {
        result[index] = shape; // create or update of a shape already in the list
      } else if (msg.type === "chat") {
        result.push(shape); // new shape the server doesn't have yet
      }
      // shape_update for a shape that isn't in the list: someone deleted it while you
      // were offline, so it's skipped (deleting wins over your edit)
    }
    return result;
  }

  private buildShape(endX: number, endY: number, id: string): Shape | null {
    const width = endX - this.startX;
    const height = endY - this.startY;
    const selectedTool = this.selectedTool;
    // const newShapeId = crypto.randomUUID();
    let shape: Shape | null = null;
    if (selectedTool === "rect") {
      shape = {
        id: id,
        rotation: 0,
        strokeColour: this.currentStrokeColour,
        strokeWidth: this.currentStrokeWidth,
        strokeStyle: this.currentStrokeStyle,
        bgFill: this.currentBgFill,
        strokeEdge: this.currentStrokeEdge,
        type: "rect",
        sloppiness: this.currentSloppiness,
        seed: this.previewSeed, // same seed as the preview, so the wobble doesn't jump on release
        x: this.startX,
        y: this.startY,
        height,
        width,
      };
    } else if (selectedTool === "circle") {
      const dx = endX - this.startX; // difference between the the mouse movement started and the current mouse position in x-axis
      const dy = endY - this.startY;

      const calradiusX = Math.abs(dx / 2); // cal. radius of x
      const calradiusY = Math.abs(dy / 2); // cal. radius of y
      shape = {
        id: id,
        rotation: 0,
        strokeColour: this.currentStrokeColour,
        strokeWidth: this.currentStrokeWidth,
        strokeStyle: this.currentStrokeStyle,
        strokeEdge: this.currentStrokeEdge,
        bgFill: this.currentBgFill,
        type: "circle",
        sloppiness: this.currentSloppiness,
        seed: this.previewSeed, // same seed as the preview, so the wobble doesn't jump on release
        x: this.startX + dx / 2,
        y: this.startY + dy / 2,
        radiusX: calradiusX,
        radiusY: calradiusY,
      };
    } else if (selectedTool === "line") {
      shape = {
        id: id,
        rotation: 0,
        strokeColour: this.currentStrokeColour,
        strokeWidth: this.currentStrokeWidth,
        strokeStyle: this.currentStrokeStyle,
        type: "line",
        sloppiness: this.currentSloppiness,
        seed: this.previewSeed, // same seed as the preview, so the wobble doesn't jump on release
        startX: this.startX,
        startY: this.startY,
        endX,
        endY,
      };
    } else if (
      selectedTool === "pencil" &&
      this.currentPencilStroke.length > 1
    ) {
      shape = {
        id: id,
        rotation: 0,
        strokeColour: this.currentStrokeColour,
        strokeWidth: this.currentStrokeWidth,
        strokeStyle: this.currentStrokeStyle,
        bgFill: this.currentBgFill,
        type: "pencil",
        points: this.currentPencilStroke,
      };
      // this.currentPencilStroke = [];
    } else if (selectedTool === "diamond") {
      const dx = endX - this.startX;
      const dy = endY - this.startY;

      // center of the diamond from where the drag happens
      const cx = this.startX + dx / 2;
      const cy = this.startY + dy / 2;

      const width = Math.abs(dx);
      const height = Math.abs(dy);
      shape = {
        id: id,
        rotation: 0,
        strokeColour: this.currentStrokeColour,
        strokeWidth: this.currentStrokeWidth,
        strokeStyle: this.currentStrokeStyle,
        bgFill: this.currentBgFill,
        strokeEdge: this.currentStrokeEdge,
        type: "diamond",
        sloppiness: this.currentSloppiness,
        seed: this.previewSeed, // same seed as the preview, so the wobble doesn't jump on release
        x: cx,
        y: cy,
        width: width,
        height: height,
      };
    } else if (selectedTool === "arrow") {
      shape = {
        id: id,
        rotation: 0,
        strokeColour: this.currentStrokeColour,
        strokeWidth: this.currentStrokeWidth,
        strokeStyle: this.currentStrokeStyle,
        type: "arrow",
        sloppiness: this.currentSloppiness,
        seed: this.previewSeed, // same seed as the preview, so the wobble doesn't jump on release
        x: this.startX,
        y: this.startY,
        toX: endX,
        toY: endY,
      };
    }
    return shape;
  }

  // if sender closed their tab mid-drag
  private sweepStalePreviews = () => {
    const now = Date.now();
    let removed = false;
    this.remotePreviews.forEach((p, id) => {
      if (now - p.receivedAt > PREVIEW_STALE_MS) {
        this.remotePreviews.delete(id); // deleting inside Map.forEach is safe
        removed = true;
      }
    });
    if (removed && !this.isDrawingNewShape()) this.clearCanvas();
  };

  // true while the mouse is down with a shape tool: the in-progress shape exists only on the
  // canvas pixels (painted by mouseMoveHandler), not in any state clearCanvas redraws from
  private isDrawingNewShape() {
    return this.clicked && DRAW_TOOLS.includes(this.selectedTool);
  }

  // Network events (cursors, previews) can arrive far faster than the screen refreshes. Merge them
  // into at most one redraw per animation frame. Skipped while we draw a new shape: that shape
  // exists only as pixels painted by mouseMoveHandler, so a redraw would wipe it; our next
  // mousemove redraws anyway and picks up whatever arrived.
  private requestRedraw() {
    if (this.redrawQueued) return;
    this.redrawQueued = true;
    requestAnimationFrame(() => {
      this.redrawQueued = false;
      if (!this.isDrawingNewShape()) this.clearCanvas(); // clearCanvas itself returns if destroyed
    });
  }
}
