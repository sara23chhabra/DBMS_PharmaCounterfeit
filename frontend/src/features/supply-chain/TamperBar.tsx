import * as DM from "@radix-ui/react-dropdown-menu";
import * as D from "@radix-ui/react-dialog";
import { useMutation } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, Database, Lock, RotateCcw, ShieldCheck, ShieldX, Boxes } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import { integrityApi } from "@/api/integrity";
import { useRefreshAll } from "@/api/queries";
import type { IntegrityReport, PackLedger, TamperResponse } from "@/api/types";
import { Pattern } from "@/components/Pattern";
import { Button } from "@/components/ui/button";
import { isAdmin, useSession } from "@/store/session";
import { cn } from "@/lib/utils";

/** Admin-only demo controls: tamper a ledger block or a MySQL record, then revert. */
export function TamperBar({ pack, integrity, onResult }: { pack?: PackLedger; integrity?: IntegrityReport; onResult: (r: IntegrityReport) => void }) {
  const { user } = useSession();
  const admin = isAdmin(user);
  const refresh = useRefreshAll();
  const [blockOpen, setBlockOpen] = useState(false);
  const lastBlock = pack?.blocks.length ? Math.max(...pack.blocks.map((b) => b.block_index)) : 0;
  const [blockIdx, setBlockIdx] = useState("");
  const op = useMutation({
    mutationFn: (f: () => Promise<TamperResponse>) => f(),
    onSuccess: (r) => {
      onResult(r.integrity);
      refresh();
      const msg = r.action === "REVERT_TAMPERING" ? (r.integrity.passed ? "Original values restored. The ledger checks out again." : "Reverted, but the check still reports problems.")
        : r.action === "TAMPER_MONGO_BLOCK" ? `Block #${r.tampered_block_index} altered in MongoDB.`
          : "MySQL records altered without going through the ledger.";
      (r.action === "REVERT_TAMPERING" ? toast.success : toast.error)(msg, { description: `${r.integrity.counts.total} integrity findings now.` });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.code : "Tamper action failed", { description: e instanceof Error ? e.message : String(e) }),
  });
  const failing = integrity && !integrity.passed;
  const anyTampered = integrity?.tamper_state?.any_tampered || failing;
  const idx = blockIdx === "" ? lastBlock : Number(blockIdx);
  const idxOk = Number.isInteger(idx) && idx >= 0;

  return (
    <div className="relative flex items-center gap-2 overflow-hidden rounded-xl border border-brick/70 bg-mortuum/40 py-1.5 pl-2 pr-1.5">
      <Pattern variant="B" className="inset-0" opacity={0.3} drift={3} />
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={failing ? "f" : "p"} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
          className={cn("relative inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-bold",
            failing ? "bg-brick text-parchment" : "bg-sage/25 text-[#b5c7b0]")}>
          {failing ? <ShieldX className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
          {integrity ? (failing ? `Integrity failed (${integrity.counts.total})` : "Ledger verified") : "Checking"}
        </motion.span>
      </AnimatePresence>
      {admin ? (
        <>
          <DM.Root>
            <DM.Trigger asChild>
              <Button variant="danger" size="sm" className="relative" busy={op.isPending && op.variables !== integrityApi.revert}>
                Simulate tampering <ChevronDown className="h-3.5 w-3.5" />
              </Button>
            </DM.Trigger>
            <DM.Portal>
              <DM.Content align="end" sideOffset={6} className="z-[70] w-[300px] rounded-xl border border-brick bg-cadet p-1.5 text-slate-mist shadow-plate">
                <DM.Item onSelect={() => { setBlockIdx(""); setBlockOpen(true); }} className="flex cursor-pointer gap-3 rounded-lg p-2.5 outline-none data-[highlighted]:bg-mortuum">
                  <Boxes className="mt-0.5 h-5 w-5 shrink-0 text-[#e5a3a7]" />
                  <div><div className="font-bold text-parchment">Tamper ledger block</div><div className="text-[12px]">Change one sealed block in MongoDB. You pick the block.</div></div>
                </DM.Item>
                <DM.Item onSelect={() => op.mutate(integrityApi.tamperMysql)} className="flex cursor-pointer gap-3 rounded-lg p-2.5 outline-none data-[highlighted]:bg-mortuum">
                  <Database className="mt-0.5 h-5 w-5 shrink-0 text-[#e5a3a7]" />
                  <div><div className="font-bold text-parchment">Tamper MySQL record</div><div className="text-[12px]">Edit a trace event, lot and batch behind the ledger's back. The backend picks demo records.</div></div>
                </DM.Item>
              </DM.Content>
            </DM.Portal>
          </DM.Root>
          <Button variant="outline" size="sm" className="relative bg-cadet/60" disabled={!anyTampered} busy={op.isPending && op.variables === integrityApi.revert}
            onClick={() => op.mutate(integrityApi.revert)}>
            <RotateCcw className="h-3.5 w-3.5" /> Revert tampering
          </Button>
          <D.Root open={blockOpen} onOpenChange={setBlockOpen}>
            <D.Portal>
              <D.Overlay className="fixed inset-0 z-[60] bg-ink/60" />
              <D.Content aria-describedby={undefined} className="fixed left-1/2 top-1/2 z-[61] w-[min(420px,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-xl2 border border-brick bg-cadet p-6 shadow-plate">
                <D.Title className="display text-2xl text-tan">Tamper a ledger block</D.Title>
                <p className="mt-2 text-sm text-slate-mist">The default is the newest block of the demonstrated pack, so the break shows up on its route.</p>
                <label className="field-label mt-4" htmlFor="bi">Block index</label>
                <input id="bi" inputMode="numeric" className="input-dark font-mono" placeholder={String(lastBlock)} value={blockIdx}
                  onChange={(e) => setBlockIdx(e.target.value.replace(/\D/g, ""))} />
                {!idxOk && <p className="mt-1 text-[12px] text-[#e5a3a7]">Enter a block number.</p>}
                <div className="mt-6 flex justify-end gap-2">
                  <D.Close className="h-10 rounded-lg px-4 text-sm font-semibold text-slate-light hover:text-tan">Cancel</D.Close>
                  <Button variant="danger" disabled={!idxOk} onClick={() => { setBlockOpen(false); op.mutate(() => integrityApi.tamperBlock(idx)); }}>
                    Tamper block #{idxOk ? idx : ""}
                  </Button>
                </div>
              </D.Content>
            </D.Portal>
          </D.Root>
        </>
      ) : (
        <Link to="/login?role=admin&next=/supply-chain" className="relative inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold text-[#e5a3a7] hover:bg-mortuum">
          <Lock className="h-3.5 w-3.5" /> Log in as System Admin to tamper
        </Link>
      )}
    </div>
  );
}
