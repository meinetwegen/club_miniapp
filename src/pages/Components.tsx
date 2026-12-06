import { useState } from "react";
import { api, confirmAsync, fmtShort, haptic, notify, useApi, useBusy } from "../api";
import { Empty, ErrorBox, Loading } from "../ui";

const STATUS: Record<string, [string, string]> = {
  pending: ["На рассмотрении", "warn"],
  approved: ["Одобрено", "ok"],
  rejected: ["Отклонено", "bad"],
  cancelled: ["Отменено", ""],
};

/** Каталог склада для всех участников + заявки на получение компонентов. */
export default function Components() {
  const items = useApi<any[]>("components");
  const mine = useApi<any[]>("my-requests");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  if (items.error) return <ErrorBox message={items.error} onRetry={items.reload} />;
  if (!items.data) return <Loading />;

  const list = items.data.filter((i) => `${i.name} ${i.category ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  const refresh = () => { items.reload(); mine.reload(); };

  return (
    <>
      <p className="small muted note">Выберите, что нужно. Заявку рассмотрит президент клуба, ответ придёт в Telegram.</p>

      {(mine.data?.length ?? 0) > 0 && <MyRequests list={mine.data!} onChange={refresh} />}

      <h2>Каталог</h2>
      {items.data.length > 6 && (
        <input className="search" placeholder="Поиск по названию или категории" value={q} onChange={(e) => setQ(e.target.value)} />
      )}
      {items.data.length === 0 && <Empty title="Каталог пока пуст" text="Менторы скоро добавят компоненты и инструменты." />}
      {items.data.length > 0 && list.length === 0 && <p className="muted">Ничего не нашлось.</p>}

      {list.map((i) => (
        <article className="card" key={i.id}>
          <div className="row">
            <div>
              <h3>{i.name}</h3>
              <p className="small muted">{i.category || "Без категории"}</p>
            </div>
            <span className={`chip ${i.available > 0 ? "ok" : "warn"}`}>{i.available > 0 ? `В наличии ${i.available}` : "Нет в наличии"}</span>
          </div>
          {i.note && <p className="small muted" style={{ marginTop: 6 }}>{i.note}</p>}
          {i.available > 0 && (
            <button className="btn ghost block" style={{ marginTop: 12 }} aria-expanded={open === i.id} onClick={() => setOpen(open === i.id ? null : i.id)}>
              {open === i.id ? "Закрыть" : "Запросить"}
            </button>
          )}
          {open === i.id && <RequestForm item={i} onDone={() => { setOpen(null); refresh(); }} />}
        </article>
      ))}
    </>
  );
}

function RequestForm({ item, onDone }: { item: any; onDone: () => void }) {
  const { busy, run } = useBusy();
  const [f, setF] = useState({ qty: "1", purpose: "", due_at: "" });

  const send = () =>
    run(async () => {
      if (!f.purpose.trim()) return notify("Напишите, для чего нужны компоненты. Так президенту проще решить.");
      await api("request-create", { item_id: item.id, ...f });
      haptic("success");
      notify("Заявка отправлена. Когда президент ответит, вам придёт сообщение в Telegram.");
      onDone();
    });

  return (
    <div className="form" style={{ marginTop: 12 }}>
      <label className="small muted" htmlFor={`q-${item.id}`}>Сколько штук (доступно {item.available})</label>
      <input id={`q-${item.id}`} type="number" min="1" max={item.available} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} />
      <textarea aria-label="Для чего нужно" placeholder="Для чего нужно: проект, занятие, эксперимент" rows={3} maxLength={300} value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} />
      <label className="small muted" htmlFor={`d-${item.id}`}>Когда вернёте (по желанию)</label>
      <input id={`d-${item.id}`} type="date" value={f.due_at} onChange={(e) => setF({ ...f, due_at: e.target.value })} />
      <button className="btn" disabled={busy} onClick={send}>Отправить заявку</button>
    </div>
  );
}

function MyRequests({ list, onChange }: { list: any[]; onChange: () => void }) {
  const { busy, run } = useBusy();
  const cancel = (r: any) =>
    run(async () => {
      if (!(await confirmAsync("Отменить заявку?"))) return;
      await api("request-cancel", { id: r.id });
      onChange();
    });

  return (
    <>
      <h2>Мои заявки</h2>
      {list.slice(0, 8).map((r) => {
        const [label, tone] = STATUS[r.status] ?? [r.status, ""];
        return (
          <article className="card req" key={r.id}>
            <div className="row">
              <h3>{r.item?.name} × {r.qty}</h3>
              <span className={`chip ${tone}`}>{label}</span>
            </div>
            <p className="small muted">{fmtShort(r.created_at)}{r.due_at ? ` · вернуть до ${fmtShort(r.due_at)}` : ""}</p>
            {r.status === "approved" && <p className="small">Заберите у ментора или президента клуба.</p>}
            {r.status === "rejected" && r.reject_reason && <p className="small">Причина: {r.reject_reason}</p>}
            {r.status === "pending" && (
              <button className="btn quiet" disabled={busy} onClick={() => cancel(r)}>Отменить заявку</button>
            )}
          </article>
        );
      })}
    </>
  );
}
