export const roles = { admin: 'Administrator', student: 'Student', chef: 'Canteen staff' };

export function Brand() {
  return <span className="brand"><span className="brand-mark" aria-hidden="true">F</span>FoodOPT</span>;
}

export function Message({ error, notice }) {
  if (error) return <p className="message error" role="alert">{error}</p>;
  if (notice) return <p className="message" role="status">{notice}</p>;
  return null;
}

export function PageTitle({ title, children }) {
  return <div className="page-title">
    <h1>{title}</h1>
    {children && <p className="muted">{children}</p>}
  </div>;
}
