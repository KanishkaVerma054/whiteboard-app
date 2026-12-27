// Centered dialog over a dimmed backdrop; clicking the backdrop closes it.
export const Modal = ({ onClose, children }: { onClose: () => void; children: React.ReactNode }) => (
  <>
    <div className="fixed inset-0 z-40 bg-black/50" onClick={onClose} />
    <div className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[min(90vw,30rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl bg-neutral-900 p-5 sm:p-8 text-white select-none">
      {children}
    </div>
  </>
);
