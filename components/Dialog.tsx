import { useRef, useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
export function Dialog({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section className="dialog-body">
        <div className="line">
          <h2 id="dialog-title">{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X size={22} />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}
