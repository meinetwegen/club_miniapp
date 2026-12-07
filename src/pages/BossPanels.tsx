import { useState } from "react";
import { api, confirmAsync, fmtShort, haptic, notify, openLink, PAY_STATUS, plural, useApi, useBusy } from "../api";
import { Empty, ErrorBox, Loading } from "../ui";

const who = (u: any) => `${u?.first_name ?? "Без имени"}${u?.username ? ` (@${u.username})` : ""}`;

/** Поле причины отказа, которое раскрывается по кнопке «Отклонить». */
function RejectBox({ busy, onSend, onCancel }: { busy: boolean; onSend: (reason: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState("");
  return (
    <div className="form" style={{ marginTop: 12 }}>
      <input aria-label="Причина отказа" placeholder="Причина (по желанию): её увидит участник" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="actions" style={{ marginTop: 0 }}>
        <button className="btn danger ghost" disabled={busy} onClick={() => onSend(reason)}>Отклонить</button>
        <button className="btn quiet" onClick={onCancel}>Назад</button>
      </div>
    </div>
  );
}

// ---------- заявки на компоненты ----------
export function RequestsAdmin({ onChange }: { onChange: () => void }) {
  const { data, error, reload } = useApi<any[]>("requests");
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const pending = data.filter((r) => r.status === "pending");
  const done = data.filter((r) => r.status !== "pending" && r.status !== "cancelled");
  const refresh = () => { reload(); onChange(); };

  return (
    <>
      <h2 style={{ marginTop: 4 }}>Ждут решения ({pending.length})</h2>
      {pending.length === 0 && <Empty title="Новых заявок нет" text="Когда участник запросит компоненты, вы получите сообщение от бота." />}
      {pending.map((r) => <RequestCard key={r.id} r={r} onChange={refresh} />)}

      {done.length > 0 && (
        <>
          <h2>Недавние решения</h2>
          {done.slice(0, 15).map((r) => (
            <article className="card req" key={r.id}>
              <div className="row">
                <h3>{r.item?.name} × {r.qty}</h3>
                <span className={`chip ${r.status === "approved" ? "ok" : "bad"}`}>{r.status === "approved" ? "Одобрено" : "Отклонено"}</span>
              </div>
              <p className="small muted">{who(r.user)} · {fmtShort(r.decided_at ?? r.created_at)}</p>
            </article>
          ))}
        </>
      )}
    </>
  );
}

function RequestCard({ r, onChange }: { r: any; onChange: () => void }) {
  const { busy, run } = useBusy();
  const [rejecting, setRejecting] = useState(false);
  const short = r.available < r.qty;

  const decide = (approve: boolean, reason = "") =>
    run(async () => {
      if (approve && !(await confirmAsync(`Одобрить выдачу: ${r.item?.name} × ${r.qty}?`))) return;
      await api("request-decide", { id: r.id, approve, reason });
      haptic("success");
      onChange();
    });

  return (
    <article className="card req">
      <div className="row">
        <h3>{r.item?.name} × {r.qty}</h3>
        <span className={`chip ${short ? "warn" : "ok"}`}>В наличии {r.available}</span>
      </div>
      <p className="small muted">{who(r.user)} · {fmtShort(r.created_at)}</p>
      <p className="why">{r.purpose}</p>
      {r.due_at && <p className="small muted">Вернёт до {fmtShort(r.due_at)}</p>}
      {short && <p className="small" style={{ color: "var(--warn)" }}>Сейчас на складе меньше, чем просят: одобрить не получится, пока не вернут.</p>}

      {rejecting ? (
        <RejectBox busy={busy} onSend={(reason) => decide(false, reason)} onCancel={() => setRejecting(false)} />
      ) : (
        <div className="actions">
          <button className="btn" disabled={busy || short} onClick={() => decide(true)}>Одобрить</button>
          <button className="btn ghost danger" disabled={busy} onClick={() => setRejecting(true)}>Отклонить</button>
        </div>
      )}
    </article>
  );
}

// ---------- квитанции об оплате ----------
export function PaymentsAdmin({ onChange }: { onChange: () => void }) {
  const { data, error, reload } = useApi<any[]>("payments");
  const [all, setAll] = useState(false);
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const pending = data.filter((p) => p.status === "pending");
  const list = all ? data : pending;
  const refresh = () => { reload(); onChange(); };

  return (
    <>
      <div className="seg" role="group" aria-label="Фильтр">
        <button aria-pressed={!all} onClick={() => setAll(false)}>Ждут проверки ({pending.length})</button>
        <button aria-pressed={all} onClick={() => setAll(true)}>Все</button>
      </div>
      {list.length === 0 && (
        <Empty title={all ? "Квитанций пока нет" : "Всё проверено"} text={all ? "Они появятся, когда участники загрузят оплату за платные мероприятия." : undefined} />
      )}
      {list.map((p) => <PaymentCard key={p.id} p={p} onChange={refresh} />)}
    </>
  );
}

function PaymentCard({ p, onChange }: { p: any; onChange: () => void }) {
  const { busy, run } = useBusy();
  const [rejecting, setRejecting] = useState(false);
  const [reopen, setReopen] = useState(false);
  const decided = p.status !== "pending" && !reopen;
  const tone = p.status === "approved" ? "ok" : p.status === "rejected" ? "bad" : "warn";

  const view = () =>
    run(async () => {
      const r = await api<{ url: string }>("payment-receipt", { id: p.id });
      openLink(r.url);
    });

  const decide = (approve: boolean, reason = "") =>
    run(async () => {
      await api("payment-decide", { id: p.id, approve, reason });
      haptic("success");
      setRejecting(false);
      setReopen(false);
      onChange();
    });

  return (
    <article className="card req">
      <div className="row">
        <h3>{who(p.user)}</h3>
        <span className={`chip ${tone}`}>{PAY_STATUS[p.status]}</span>
      </div>
      <p className="small muted">«{p.event?.title}» · {p.amount ? `${p.amount.toLocaleString("ru-RU")} ₸` : ""} · загружена {fmtShort(p.created_at)}</p>
      {p.status === "rejected" && p.reject_reason && <p className="small">Причина отказа: {p.reject_reason}</p>}

      <div className="actions">
        <button className="btn ghost" disabled={busy} onClick={view}>Открыть квитанцию</button>
        {decided && <button className="btn quiet" onClick={() => setReopen(true)}>Пересмотреть</button>}
      </div>

      {!decided && !rejecting && (
        <div className="actions">
          <button className="btn" disabled={busy} onClick={() => decide(true)}>Подтвердить оплату</button>
          <button className="btn ghost danger" disabled={busy} onClick={() => setRejecting(true)}>Отклонить</button>
        </div>
      )}
      {!decided && rejecting && <RejectBox busy={busy} onSend={(r) => decide(false, r)} onCancel={() => setRejecting(false)} />}
    </article>
  );
}

// ---------- рассылка ----------
const AUDIENCE: [string, string][] = [
  ["all", "Все пользователи"],
  ["members", "Только участники"],
  ["mentors", "Только менторы"],
  ["staff", "Менторы и президент"],
  ["event", "Записавшиеся на мероприятие"],
  ["unpaid", "Не оплатившие мероприятие"],
];
const AUD_LABEL = Object.fromEntries(AUDIENCE) as Record<string, string>;

export function BroadcastAdmin() {
  const { data, error, reload } = useApi<any>("broadcast-info");
  const { busy, run } = useBusy();
  const [audience, setAudience] = useState("all");
  const [eventId, setEventId] = useState("");
  const [text, setText] = useState("");

  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const needsEvent = audience === "event" || audience === "unpaid";
  const events: any[] = audience === "unpaid" ? data.events.filter((e: any) => e.price) : data.events;
  const ev = events.find((e) => e.id === eventId);
  const count = ["all", "members", "mentors", "staff"].includes(audience) ? data[audience] : audience === "event" ? ev?.registered : ev?.unpaid;

  const send = () =>
    run(async () => {
      if (!text.trim()) return notify("Напишите текст сообщения");
      if (needsEvent && !ev) return notify("Выберите мероприятие");
      if (!count) return notify("В этой группе пока никого нет");
      if (!(await confirmAsync(`Отправить сообщение: ${count} ${plural(count, "получателю", "получателям", "получателям")}? Отменить рассылку после отправки нельзя.`))) return;
      const r = await api<{ total: number; sent: number }>("broadcast-send", { audience, event_id: needsEvent ? eventId : null, text });
      haptic("success");
      notify(`Готово. Доставлено ${r.sent} из ${r.total}.${r.sent < r.total ? " Остальные не нажимали Start у бота или заблокировали его." : ""}`);
      setText("");
      reload();
    });

  return (
    <>
      <div className="card form">
        <h3>Сообщение участникам</h3>
        <p className="small muted">Придёт от бота в Telegram с кнопкой «Открыть приложение». Для новостей лучше использовать вкладку «Новости».</p>
        <label className="small muted" htmlFor="aud">Кому</label>
        <select id="aud" value={audience} onChange={(e) => { setAudience(e.target.value); setEventId(""); }}>
          {AUDIENCE.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {needsEvent && (
          <>
            <label className="small muted" htmlFor="evsel">Мероприятие</label>
            <select id="evsel" value={eventId} onChange={(e) => setEventId(e.target.value)}>
              <option value="">— выберите —</option>
              {events.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title} · {fmtShort(e.starts_at)} ({audience === "unpaid" ? e.unpaid : e.registered})
                </option>
              ))}
            </select>
            {audience === "unpaid" && events.length === 0 && <p className="small muted">Платных мероприятий за последний месяц нет.</p>}
          </>
        )}
        <textarea aria-label="Текст" placeholder="Например: занятие переносится на 19:00, возьмите ноутбуки" rows={5} maxLength={3500} value={text} onChange={(e) => setText(e.target.value)} />
        <p className="small muted count">{text.length}/3500{count != null ? ` · получателей: ${count}` : ""}</p>
        <button className="btn" disabled={busy} onClick={send}>Отправить</button>
      </div>

      {data.history.length > 0 && (
        <>
          <h2>Отправленные</h2>
          <div className="card">
            {data.history.map((h: any, i: number) => (
              <div className={i ? "hist" : ""} key={h.id}>
                <p className="small muted">{fmtShort(h.created_at)} · {AUD_LABEL[h.audience]} · доставлено {h.sent} из {h.total}</p>
                <p>{h.body.length > 160 ? h.body.slice(0, 160) + "…" : h.body}</p>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
