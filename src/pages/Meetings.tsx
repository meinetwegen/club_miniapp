import { useState } from "react";
import { api, confirmAsync, dayLabel, haptic, notify, relDay, timeRange, toLocalInput, useApi, useBusy } from "../api";
import { Empty, ErrorBox, Icon, Loading } from "../ui";

/** Собрания видят только менторы и президент. Назначать и менять может только президент. */
export default function Meetings({ boss }: { boss: boolean }) {
  const { data, error, reload } = useApi<any[]>("meetings");
  const [past, setPast] = useState(false);
  const [creating, setCreating] = useState(false);

  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const now = Date.now();
  const list = data.filter((m) => (new Date(m.starts_at).getTime() < now) === past);
  if (past) list.reverse();

  return (
    <>
      <p className="small muted note">Собрания видны только менторам и президенту. Участники их не видят.</p>

      {boss && (
        <>
          <button className="btn block" onClick={() => setCreating(!creating)}>
            {creating ? "Закрыть" : "Назначить собрание"}
          </button>
          {creating && <MeetingForm onDone={() => { setCreating(false); reload(); }} />}
        </>
      )}

      <div className="seg spaced" role="group" aria-label="Период">
        <button aria-pressed={!past} onClick={() => setPast(false)}>Ближайшие</button>
        <button aria-pressed={past} onClick={() => setPast(true)}>Прошедшие</button>
      </div>

      {list.length === 0 ? (
        <Empty
          title={past ? "Прошедших собраний нет" : "Собраний пока нет"}
          text={boss && !past ? "Назначьте собрание, и менторы получат напоминание за сутки." : undefined}
        />
      ) : (
        list.map((m) => <MeetingCard key={m.id} m={m} past={past} boss={boss} onChange={reload} />)
      )}
    </>
  );
}

function MeetingCard({ m, past, boss, onChange }: { m: any; past: boolean; boss: boolean; onChange: () => void }) {
  const { busy, run } = useBusy();
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState(false);
  const rel = past ? null : relDay(m.starts_at);
  const long = (m.agenda ?? "").length > 160;

  const del = () =>
    run(async () => {
      const msg = past ? `Удалить собрание «${m.title}»?` : `Отменить собрание «${m.title}»? Менторы получат уведомление.`;
      if (!(await confirmAsync(msg))) return;
      await api("meeting-delete", { id: m.id });
      onChange();
    });

  return (
    <article className="card meeting">
      <header className="when">
        <p>
          {rel && <span className="chip cyan">{rel}</span>}
          <time dateTime={m.starts_at}>{dayLabel(m.starts_at)}</time>
        </p>
        <p className="time">{timeRange(m.starts_at, m.duration_min)}</p>
      </header>
      <h3>{m.title}</h3>
      {m.location && (
        <ul className="facts">
          <li><Icon name="pin" size={17} />{m.location}</li>
        </ul>
      )}
      {m.agenda && (
        <>
          <p className={open || !long ? "pre desc" : "pre desc clamp"}>{m.agenda}</p>
          {long && (
            <button className="btn quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? "Свернуть" : "Вся повестка"}
            </button>
          )}
        </>
      )}

      <Rsvp m={m} past={past} onChange={onChange} />

      {boss && (
        <div className="actions">
          <button className="btn ghost" onClick={() => setEdit(!edit)}>{edit ? "Закрыть" : "Изменить"}</button>
          <button className="btn ghost danger" disabled={busy} onClick={del}>{past ? "Удалить" : "Отменить"}</button>
        </div>
      )}
      {edit && <MeetingForm initial={m} onDone={() => { setEdit(false); onChange(); }} />}
    </article>
  );
}

/** «Приду / Не смогу» и сводка: кто придёт, кто нет, от кого ответа ещё нет. */
function Rsvp({ m, past, onChange }: { m: any; past: boolean; onChange: () => void }) {
  const { busy, run } = useBusy();
  const answer = (a: "yes" | "no") =>
    run(async () => {
      await api("meeting-rsvp", { id: m.id, answer: a });
      haptic("light");
      onChange();
    });

  return (
    <div className="rsvp">
      {!past && (
        <div className="seg" role="group" aria-label="Ваш ответ" style={{ marginBottom: 0 }}>
          <button aria-pressed={m.my_answer === "yes"} disabled={busy} onClick={() => answer("yes")}>Приду</button>
          <button aria-pressed={m.my_answer === "no"} disabled={busy} onClick={() => answer("no")}>Не смогу</button>
        </div>
      )}
      <div className="rsvp-sum small">
        <p><b>Придут ({m.yes.length}):</b> <span className="muted">{m.yes.join(", ") || "пока никто"}</span></p>
        {m.no.length > 0 && <p><b>Не смогут ({m.no.length}):</b> <span className="muted">{m.no.join(", ")}</span></p>}
        {!past && m.waiting.length > 0 && <p><b>Не ответили ({m.waiting.length}):</b> <span className="muted">{m.waiting.join(", ")}</span></p>}
      </div>
    </div>
  );
}

function MeetingForm({ initial, onDone }: { initial?: any; onDone: () => void }) {
  const { busy, run } = useBusy();
  const [f, setF] = useState({
    title: initial?.title ?? "",
    agenda: initial?.agenda ?? "",
    starts_at: initial ? toLocalInput(initial.starts_at) : "",
    duration_min: String(initial?.duration_min ?? 60),
    location: initial?.location ?? "",
    notify: true,
  });
  const set = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.value });

  const save = () =>
    run(async () => {
      if (!f.title.trim() || !f.starts_at) return notify("Укажите тему и дату собрания");
      const payload = { ...f, starts_at: new Date(f.starts_at).toISOString() };
      const r = await api<{ sent?: number }>(initial ? "meeting-update" : "meeting-create", initial ? { ...payload, id: initial.id } : payload);
      haptic("success");
      if (!initial && f.notify) notify(`Собрание назначено. Менторам и президенту отправлено сообщений: ${r.sent ?? 0}.`);
      onDone();
    });

  return (
    <div className="card form">
      <input aria-label="Тема" placeholder="Тема собрания" maxLength={120} value={f.title} onChange={set("title")} />
      <label className="small muted" htmlFor="m-start">Дата и время начала</label>
      <input id="m-start" type="datetime-local" value={f.starts_at} onChange={set("starts_at")} />
      <input aria-label="Длительность" type="number" min="10" max="1440" placeholder="Длительность, минут" value={f.duration_min} onChange={set("duration_min")} />
      <input aria-label="Место" placeholder="Место или ссылка на звонок" maxLength={200} value={f.location} onChange={set("location")} />
      <textarea aria-label="Повестка" placeholder="Повестка: что будем обсуждать" rows={4} maxLength={4000} value={f.agenda} onChange={set("agenda")} />
      {!initial && (
        <label className="check">
          <input type="checkbox" checked={f.notify} onChange={(e) => setF({ ...f, notify: e.target.checked })} />
          <span>Сразу сообщить менторам в Telegram</span>
        </label>
      )}
      {initial && <p className="small muted">Если изменить время, менторы получат сообщение о переносе, а напоминание за сутки сработает заново.</p>}
      <button className="btn" disabled={busy} onClick={save}>{initial ? "Сохранить" : "Назначить"}</button>
    </div>
  );
}
