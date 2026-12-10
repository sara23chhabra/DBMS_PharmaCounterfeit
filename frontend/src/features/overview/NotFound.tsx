import { Link } from "react-router-dom";
import { Sticker } from "@/components/stickers/Sticker";
import { Pattern } from "@/components/Pattern";

export default function NotFound() {
  return (
    <div className="relative grid min-h-[calc(100vh-var(--topbar-h))] place-items-center overflow-hidden bg-ink px-6">
      <Pattern className="inset-y-0 right-0 w-[40%]" opacity={0.18} />
      <div className="relative text-center">
        <div className="idle-float mx-auto w-fit"><Sticker kind="BLISTER" size={140} /></div>
        <h1 className="display mt-4 text-5xl text-tan">This page is not on the route</h1>
        <p className="mt-3 text-slate-light">The address does not match any page.</p>
        <Link to="/" className="mt-6 inline-flex h-10 items-center rounded-lg bg-tan px-4 font-semibold text-cadet">Go to the overview</Link>
      </div>
    </div>
  );
}
