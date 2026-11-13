const COLUMNS = ["Backlog", "Ready", "Running", "Needs review", "Done"] as const;

export default function BoardPage() {
  return (
    <main className="board">
      {COLUMNS.map((column) => (
        <section key={column} className="column" aria-label={column}>
          <h2>{column}</h2>
        </section>
      ))}
    </main>
  );
}
