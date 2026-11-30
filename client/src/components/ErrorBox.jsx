export default function ErrorBox({ error }) {
  if (!error) return null;
  const details = error.errors || [];

  return (
    <div className="error" role="alert">
      <strong>{error.message}</strong>
      {details.length > 0 && (
        <ul>
          {details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      )}
    </div>
  );
}