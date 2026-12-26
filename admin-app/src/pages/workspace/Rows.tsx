export function Rows({ columns, rows }: { columns: string[]; rows: unknown[][] }) {
  return (
    <div className="ws-table">
      <table>
        <thead><tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
        <tbody>{rows.map((row, n) => <tr key={n}>{row.map((cell, i) => <td key={i}>{cell === null ? '–' : String(cell)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
