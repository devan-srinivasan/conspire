import type { CSSProperties } from "react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef } from "react";
import {
  Background, BackgroundVariant, ConnectionLineType, Handle, Position, ReactFlow, ReactFlowProvider, getStraightPath, useNodesInitialized,
  useNodesState, useReactFlow, type Edge as FlowEdge, type EdgeProps, type Node as FlowNode, type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { forceCollide, forceLink, forceManyBody, forceSimulation, type Simulation, type SimulationLinkDatum, type SimulationNodeDatum } from "d3-force";
import { formatEventDate } from "../labels";
import { organize } from "../layout";
import type { BoardCard, Edge } from "../types";
import { KindTag, VerdictText } from "./Tags";
import { VoteButtons } from "./VoteButtons";

const W = 250, H = 160;
const PIN_Y = 11; // where a string is tied on a card, measured from its top edge
// Physics: strings are soft springs, each card is gently pulled to its organised spot, and cards
// repel a little. Collision is only a soft nudge, so cards may still overlap. Low friction gives the jiggle.
const REST = 290, K_LINK = 0.6, CHARGE = -150, HOME = 0.02, HOME_PLACED = 0.1, SOFT_RADIUS = 115, SOFT_STRENGTH = 0.25;

/** x is the card's horizontal centre and y its top edge. `ax`/`ay` is the spot it is pulled toward. */
interface SimNode extends SimulationNodeDatum { id: number; x: number; y: number; ax: number; ay: number; placed: boolean }
type Link = SimulationLinkDatum<SimNode>;
type CardData = { card: BoardCard; className: string };
type CardNode = FlowNode<CardData, "card">;

export interface BoardActions { canVote: boolean; canTie: boolean; onVote: (cardId: number, value: 1 | -1 | 0) => void }
const VotingContext = createContext<BoardActions>({ canVote: false, canTie: false, onVote: () => {} });

const GLOW_COLOR = { theory: "#a855f7", event: "#f5b942", fact: "#3b82f6" } as const;
/** Ambient glow grows with community activity (votes either way): none at 0, full at about 15. */
function glowStyle(c: BoardCard) {
  const activity = Math.min(1, Math.log2(1 + c.upvotes + c.downvotes) / 4);
  return { "--glow": activity, "--glow-color": c.verdict === "contradicted" ? "#ef4444" : GLOW_COLOR[c.kind] } as CSSProperties;
}

function CardView({ data }: NodeProps<CardNode>) {
  const { card: c, className } = data;
  const { canVote, canTie, onVote } = useContext(VotingContext);
  return (
    <div className={className} style={{ width: W, minHeight: H, ...glowStyle(c) }}>
      {/* Invisible anchors: they only tell the strings where the pin is. */}
      <Handle id="t" type="target" position={Position.Top} isConnectable={false} className="pin-handle" />
      <Handle id="s" type="source" position={Position.Top} isConnectable={false} className="pin-handle" />
      {/* Press and hold the pin, then drag to another card to tie them with a new string. */}
      {canTie && <Handle id="pin" type="source" position={Position.Top} isConnectableEnd={false} className="pin-connect" title="Drag to another card to tie them" />}
      <span className="pin" />
      <KindTag kind={c.kind} extra={c.eventAt ? formatEventDate(c.eventAt) : undefined} />
      <span className="pin-title">{c.title}</span>
      {c.summary && <p className="pin-summary">{c.summary}</p>}
      <VerdictText verdict={c.verdict} sources={c.sourceCount} />
      <VoteButtons up={c.upvotes} down={c.downvotes} mine={c.myVote} canVote={canVote} onVote={(v) => onVote(c.id, v)} />
    </div>
  );
}

function StringView({ sourceX, sourceY, targetX, targetY, data }: EdgeProps) {
  const [path] = getStraightPath({ sourceX, sourceY, targetX, targetY });
  const settled = (data?.status ?? "verified") === "verified"; // pending and in-review strings are dashed and pulse
  if (data?.over) return <path d={path} className={settled ? "string string-over" : "string string-over string-pending"} fill="none" />;
  // A wide invisible stroke makes the string easy to hover and click; hovering makes the red one glow.
  return (
    <g className={data?.appealing ? "string-group string-appealing" : "string-group"}>
      <path d={path} className={settled ? "string" : "string string-pending"} fill="none" />
      {settled && !data?.appealed && <path d={path} className="string-hit" fill="none"><title>Click to appeal this string</title></path>}
    </g>
  );
}

const nodeTypes = { card: CardView };
const edgeTypes = { string: StringView };

interface Props {
  cards: BoardCard[]; // already filtered to what should be visible
  allCards: BoardCard[]; // every card, so hidden ones keep their place
  edges: Edge[];
  selectedId: number | null;
  /** While tying a string: the cards that may be picked. Null otherwise. */
  candidates: Set<number> | null;
  onCardClick: (id: number) => void;
  /** The string being appealed, if any, which stays lit. */
  appealId: number | null;
  onStringClick: (edgeId: number) => void;
  voting: BoardActions;
  /** A string was dragged out of `fromId`'s pin and released over `toId`. */
  onConnectCards: (fromId: number, toId: number) => void;
}

/** A borderless, pannable, zoomable and jiggly evidence board that fills its parent. */
export function Graph(props: Props) {
  return <VotingContext.Provider value={props.voting}><ReactFlowProvider><Board {...props} /></ReactFlowProvider></VotingContext.Provider>;
}

function Board({ cards, allCards, edges, selectedId, candidates, onCardClick, appealId, onStringClick, onConnectCards }: Props) {
  const { fitView, zoomIn, zoomOut } = useReactFlow();
  const [nodes, setNodes, onNodesChange] = useNodesState<CardNode>([]);
  // Positions live for as long as the board is open (until refresh); they are never saved to the server.
  const simNodes = useRef(new Map<number, SimNode>());
  const sim = useRef<Simulation<SimNode, Link>>();
  const fitted = useRef(false);

  const fit = useCallback(() => {
    const wide = window.innerWidth > 1100, side = wide ? 360 : 24; // keep clear of the side panels
    fitView({ padding: { top: "90px", bottom: "80px", left: `${side}px`, right: `${side}px` }, maxZoom: 1, duration: 300 });
  }, [fitView]);

  // One simulation for the life of the board; it paints by moving the React Flow nodes.
  useEffect(() => {
    const home = (alpha: number) => {
      for (const n of sim.current!.nodes()) {
        const k = (n.placed ? HOME_PLACED : HOME) * alpha;
        n.vx = (n.vx ?? 0) + (n.ax - n.x) * k; n.vy = (n.vy ?? 0) + (n.ay - n.y) * k;
      }
    };
    const s = forceSimulation<SimNode>()
      .alphaDecay(0.02).velocityDecay(0.3)
      .force("home", home)
      .force("charge", forceManyBody<SimNode>().strength(CHARGE).distanceMax(320))
      .force("soft", forceCollide<SimNode>(SOFT_RADIUS).strength(SOFT_STRENGTH))
      .force("link", forceLink<SimNode, Link>([]).id((d) => d.id).distance(REST).strength(K_LINK))
      .on("tick", () => {
        const at = new Map(s.nodes().map((n) => [String(n.id), n]));
        setNodes((ns) => ns.map((n) => {
          const p = at.get(n.id);
          return p && (p.x - W / 2 !== n.position.x || p.y !== n.position.y) ? { ...n, position: { x: p.x - W / 2, y: p.y } } : n;
        }));
      })
      .stop();
    sim.current = s;
    return () => { s.stop(); sim.current = undefined; };
  }, [setNodes]);

  // Cards or strings changed, or some were hidden/shown: reorganise anchors and wake the physics.
  const structure = allCards.map((c) => c.id).join() + "|" + edges.map((e) => e.id).join() + "|" + cards.map((c) => c.id).join();
  useEffect(() => {
    const s = sim.current;
    if (!s) return;
    const spots = organize(allCards, edges);
    for (const c of allCards) {
      const spot = spots.get(c.id)!, n = simNodes.current.get(c.id);
      if (!n) simNodes.current.set(c.id, { id: c.id, x: spot.x + (Math.random() - 0.5) * 120, y: spot.y + (Math.random() - 0.5) * 120, ax: spot.x, ay: spot.y, placed: false });
      else if (!n.placed) { n.ax = spot.x; n.ay = spot.y; }
    }
    const visible = cards.map((c) => simNodes.current.get(c.id)!);
    const shown = new Set(cards.map((c) => c.id));
    s.nodes(visible);
    (s.force("link") as ReturnType<typeof forceLink<SimNode, Link>>).links(
      edges.filter((e) => shown.has(e.from) && shown.has(e.to)).map((e) => ({ source: e.from, target: e.to })),
    );
    setNodes((prev) => {
      const old = new Map(prev.map((n) => [n.id, n]));
      return cards.map((c): CardNode => {
        const sn = simNodes.current.get(c.id)!;
        return { ...old.get(String(c.id)), id: String(c.id), type: "card", position: { x: sn.x - W / 2, y: sn.y }, data: { card: c, className: "pin-card" } };
      });
    });
    s.alpha(0.6).restart();
  }, [structure]); // eslint-disable-line react-hooks/exhaustive-deps

  // Selection, candidate highlighting and fresh vote counts only touch the card's look, never the physics.
  useEffect(() => {
    const latest = new Map(cards.map((c) => [c.id, c]));
    setNodes((ns) => ns.map((n) => {
      const c = latest.get(n.data.card.id) ?? n.data.card;
      const className = ["pin-card", c.verdict === "contradicted" && "pin-card-bad", c.id === selectedId && "pin-card-selected",
        candidates && (candidates.has(c.id) ? "pin-card-candidate" : "pin-card-dim")].filter(Boolean).join(" ");
      return className === n.data.className && c === n.data.card ? n : { ...n, data: { card: c, className } };
    }));
  }, [cards, selectedId, candidates, setNodes]);

  // Frame the board once, when the first cards have been measured.
  const measured = useNodesInitialized();
  useEffect(() => {
    if (measured && !fitted.current) { fitted.current = true; fit(); }
  }, [measured, fit]);

  // Each string is drawn twice: full strength under the cards and faded over them, so a string
  // crossing a card still reads dot to dot.
  const flowEdges = useMemo(() => {
    const shown = new Set(cards.map((c) => c.id));
    return edges.filter((e) => shown.has(e.from) && shown.has(e.to)).flatMap((e): FlowEdge[] => {
      const base = { source: String(e.from), target: String(e.to), sourceHandle: "s", targetHandle: "t", type: "string", selectable: false, focusable: false };
      return [{ ...base, id: `s${e.id}`, data: { edgeId: e.id, appealing: e.id === appealId, appealed: e.appealed, status: e.status } }, { ...base, id: `s${e.id}-over`, zIndex: 10, data: { over: true, status: e.status } }];
    });
  }, [cards, edges, appealId]);

  // Dragging a card pins it under the pointer; the cards tied to it follow on their strings. It stays
  // where you drop it (for this visit).
  const grab = (n: FlowNode) => {
    const s = simNodes.current.get(Number(n.id));
    if (s) { s.fx = n.position.x + W / 2; s.fy = n.position.y; }
  };
  const drop = (n: FlowNode) => {
    const s = simNodes.current.get(Number(n.id));
    if (!s) return;
    s.fx = s.fy = null; s.placed = true; s.ax = s.x; s.ay = s.y;
    sim.current?.alphaTarget(0).alpha(0.5).restart();
  };

  const autoArrange = () => {
    const spots = organize(allCards, edges);
    for (const [id, n] of simNodes.current) {
      const p = spots.get(id);
      if (p) Object.assign(n, { placed: false, ax: p.x, ay: p.y });
    }
    sim.current?.alpha(1).restart();
    setTimeout(fit, 600);
  };

  return (
    <div className="viewport">
      <ReactFlow
        aria-label="Evidence board"
        nodes={nodes} edges={flowEdges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onNodesChange={onNodesChange}
        onNodeClick={(_, n) => onCardClick(Number(n.id))}
        onEdgeClick={(_, e) => { if (e.data?.edgeId) onStringClick(e.data.edgeId as number); }}
        onNodeDragStart={(_, n) => { grab(n); sim.current?.alphaTarget(0.3).restart(); }}
        onNodeDrag={(_, n) => grab(n)}
        onNodeDragStop={(_, n) => drop(n)}
        onConnectEnd={(event, state) => {
          // Released over a card? The pin handle only starts strings, so find the card under the pointer.
          const from = state.fromNode?.id, p = "changedTouches" in event ? event.changedTouches[0] : event;
          const to = (document.elementFromPoint(p.clientX, p.clientY)?.closest(".react-flow__node") as HTMLElement | null)?.dataset.id;
          if (from && to && from !== to) onConnectCards(Number(from), Number(to));
        }}
        connectionLineType={ConnectionLineType.Straight} connectionRadius={0}
        nodesConnectable elementsSelectable={false} deleteKeyCode={null} selectionKeyCode={null}
        panOnScroll zoomOnScroll={false} zoomOnPinch zoomOnDoubleClick={false}
        minZoom={0.2} maxZoom={2} nodeDragThreshold={4} attributionPosition="bottom-left"
      >
        <Background variant={BackgroundVariant.Lines} gap={32} lineWidth={1} className="board-grid" />
      </ReactFlow>
      <div className="board-controls glass">
        <button onClick={() => zoomOut({ duration: 150 })} aria-label="Zoom out">−</button>
        <button onClick={() => zoomIn({ duration: 150 })} aria-label="Zoom in">+</button>
        <button onClick={fit}>Fit</button>
        <button onClick={autoArrange}>Auto-arrange</button>
      </div>
    </div>
  );
}
