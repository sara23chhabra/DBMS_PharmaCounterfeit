import { Handle, Position } from "@xyflow/react";
import { ROLE } from "../components/ui";

const hidden = { opacity: 0, width: 6, height: 6, border: "none" };

export function ParticipantNode({ data }) {
  const { p, onRoute, selected, dimmed } = data;
  const role = ROLE[p.participant_type] || {};
  const m = p.metrics || {};
  const count =
    p.participant_type === "SUPPLIER" ? `${m.material_lots_count} lots` :
    p.participant_type === "MANUFACTURER" ? `${m.batches_count} batches` :
    p.participant_type === "CONSUMER" ? `${(m.packs_sold || 0).toLocaleString()} bought` :
    `${(m.packs_in_stock || 0).toLocaleString()} in stock`;
  return (
    <div className={`pnode ${selected ? "selected" : ""} ${onRoute ? "route" : ""} ${dimmed ? "dimmed" : ""}`}
      style={{ "--role": role.color }} title={`${p.label}, ${p.city || ""}`}>
      <Handle type="target" position={Position.Left} style={hidden} />
      <span className="pnode-bar" aria-hidden="true" />
      <div className="pnode-main">
        <div className="pnode-name">{p.label}</div>
        <div className="pnode-sub">{p.city || role.label}<span>{count}</span></div>
      </div>
      {p.has_workspace && <span className="pnode-key" title="Has a login: open its workspace">login</span>}
      <Handle type="source" position={Position.Right} style={hidden} />
    </div>
  );
}

export function ClusterNode({ data }) {
  return (
    <div className={`cnode ${data.open ? "open" : ""} ${data.onRoute ? "route" : ""}`}
      title={data.open ? "Click to fold these pharmacies back" : "Click to show these pharmacies"}>
      <Handle type="target" position={Position.Left} style={hidden} />
      <div className="cnode-name">{data.state}</div>
      <div className="cnode-sub">
        {data.total} {data.total === 1 ? "pharmacy" : "pharmacies"}
        {data.hidden > 0 && !data.open && <span>, {data.hidden} folded</span>}
      </div>
      <span className="cnode-toggle" aria-hidden="true">{data.open ? "−" : "+"}</span>
      <Handle type="source" position={Position.Right} style={hidden} />
    </div>
  );
}

export const nodeTypes = { participant: ParticipantNode, cluster: ClusterNode };
