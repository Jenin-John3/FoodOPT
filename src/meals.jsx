import { useEffect, useState } from 'react';
import { request } from './api.js';
import { Message, PageTitle } from './ui.jsx';

function calendarDate(value, options) {
  return new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`));
}

function exportRegister(board, timeZone) {
  const rows = [
    ['Date', 'Time zone', 'Meal', 'Serving time', 'Cutoff', 'Active students', 'Opt-outs', 'Portions to prepare'],
    ...board.meals.map(meal => [
      board.date, timeZone, meal.name, meal.service, meal.deadline, board.students, meal.skipped, meal.expected
    ])
  ];
  const csv = rows.map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `foodopt-kitchen-${board.date}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function MealRow({ meal, student, busy, onChange }) {
  return <tr>
    <th scope="row">
      {meal.name}
      <span className="mobile-service">{meal.service}</span>
    </th>
    <td className="service-column time">{meal.service}</td>
    <td className="time">{meal.deadline}{meal.closed && <span className="cutoff-status">Closed</span>}</td>
    {student ? <>
      <td className={meal.skipped ? 'opted-out' : 'muted'}>{meal.skipped ? 'Skipping' : 'Attending'}</td>
      <td className="meal-action">
        {meal.closed ? <span aria-label="Changes closed">—</span> : <button
          type="button"
          className="button small"
          disabled={busy}
          aria-label={meal.skipped ? `Undo opt-out for ${meal.name.toLowerCase()}` : `Skip ${meal.name.toLowerCase()}`}
          onClick={onChange}
        >{meal.skipped ? 'Undo' : 'Skip'}</button>}
      </td>
    </> : <>
      <td className="number muted">{meal.skipped}</td>
      <td className="number expected">{meal.expected}</td>
    </>}
  </tr>;
}

export function MealBoard({ member }) {
  const student = member.role === 'student';
  const [date, setDate] = useState('');
  const [board, setBoard] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const totals = board && !student && board.meals.reduce(
    (daily, meal) => ({ skipped: daily.skipped + meal.skipped, expected: daily.expected + meal.expected }),
    { skipped: 0, expected: 0 }
  );

  useEffect(() => {
    let mounted = true;
    request(date ? `/meals?date=${date}` : '/meals').then(data => {
      if (mounted) setBoard(data);
    }).catch(problem => {
      if (mounted) setError(problem.message);
    }).finally(() => {
      if (mounted) setLoading(false);
    });
    return () => { mounted = false; };
  }, [date, attempt]);

  function selectDate(value) {
    if (value === board?.date && !error) return;
    setError('');
    setNotice('');
    setLoading(true);
    const nextDate = value === board.today ? '' : value;
    if (nextDate === date) setAttempt(previous => previous + 1);
    else setDate(nextDate);
  }

  function refresh() {
    setError('');
    setLoading(true);
    setAttempt(value => value + 1);
  }

  async function changeMeal(meal) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await request(`/meals/${board.date}/${meal.id}`, 'PUT', { skipped: !meal.skipped });
      setBoard(current => ({
        ...current,
        meals: current.meals.map(item => item.id === meal.id ? { ...item, skipped: !item.skipped } : item)
      }));
      setNotice(meal.skipped ? `You’re attending ${meal.name.toLowerCase()} again.` : `${meal.name} opt-out saved.`);
    } catch (problem) {
      if (problem.status === 409) {
        setLoading(true);
        setAttempt(value => value + 1);
      }
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  return <>
    <PageTitle title={student ? 'My meals' : 'Kitchen register'}>
      {student ? 'Skip a meal or undo an opt-out before its cutoff.' : 'Daily portion counts based on the student meal register.'}
    </PageTitle>
    <Message error={error} notice={notice} />
    {!board && loading && <p className="muted" role="status">Loading meal plan…</p>}
    {!board && error && <button type="button" className="button" onClick={refresh}>Try again</button>}
    {board && <>
      <section className="meal-register" aria-label="Meal register" aria-busy={loading}>
        <div className="date-grid" role="group" aria-label="Choose a date">
          {board.dates.map((day, index) => <button
            key={day} type="button" disabled={busy || loading}
            aria-label={calendarDate(day, { weekday: 'long', day: 'numeric', month: 'long' })}
            aria-pressed={day === board.date} className="date-button" onClick={() => selectDate(day)}
          >
            <strong>{calendarDate(day, { day: 'numeric', month: 'short' })}</strong>
            <span>{index === 0 ? 'Today' : calendarDate(day, { weekday: 'short' })}</span>
          </button>)}
        </div>
        <div className="daily-heading">
          <div>
            <h2>{calendarDate(board.date, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
            <p className="muted">
              {!student && `${board.students} active ${board.students === 1 ? 'student' : 'students'} · `}
              {member.timeZone.replaceAll('_', ' ')}
            </p>
          </div>
          {!student && <div className="register-actions">
            <button type="button" className="button small" onClick={refresh} disabled={loading}>Refresh counts</button>
            <button type="button" className="button small" onClick={() => exportRegister(board, member.timeZone)} disabled={loading}>Download CSV</button>
            <button type="button" className="button small" onClick={() => window.print()} disabled={loading}>Print</button>
          </div>}
        </div>
        <table className="meal-table" aria-label="Meals for the selected date">
          <thead>
            <tr>
              <th scope="col">Meal</th>
              <th scope="col" className="service-column">Serving time</th>
              <th scope="col">Cutoff</th>
              {student ? <><th scope="col">Status</th><th scope="col" className="meal-action">Action</th></> : <>
                <th scope="col" className="number">Opt-outs</th>
                <th scope="col" className="number">Portions</th>
              </>}
            </tr>
          </thead>
          <tbody>
            {board.meals.map(meal => <MealRow key={meal.id} meal={meal} student={student} busy={busy || loading} onChange={() => changeMeal(meal)} />)}
          </tbody>
          {totals && <tfoot>
            <tr>
              <th scope="row">Daily total</th>
              <td className="service-column"></td>
              <td></td>
              <td className="number">{totals.skipped}</td>
              <td className="number expected">{totals.expected}</td>
            </tr>
          </tfoot>}
        </table>
      </section>
    </>}
  </>;
}
