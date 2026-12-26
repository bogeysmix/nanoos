// Shows what was written in an interview: paragraphs, and the "## " titles and "- " lines a summary is made of.
// Everything is shown as text, so nothing a person or the model writes can become part of the page.
export function Written({ text }: { text: string }) {
  const blocks = text.split('\n').reduce<{ kind: 'h' | 'li' | 'p'; lines: string[] }[]>((found, line) => {
    const kind = line.startsWith('## ') ? 'h' : line.startsWith('- ') ? 'li' : 'p';
    const last = found.at(-1);
    const words = kind === 'h' ? line.slice(3) : kind === 'li' ? line.slice(2) : line;
    if (kind !== 'h' && last?.kind === kind && (kind === 'li' || line.trim())) last.lines.push(words);
    else found.push({ kind, lines: [words] });
    return found;
  }, []);
  return (
    <div className="written">
      {blocks.map((block, n) => {
        if (block.kind === 'h') return <h2 key={n}>{block.lines[0]}</h2>;
        if (block.kind === 'li') return <ul key={n}>{block.lines.map((line, i) => <li key={i}>{line}</li>)}</ul>;
        const words = block.lines.join('\n').trim();
        return words && <p key={n}>{words}</p>;
      })}
    </div>
  );
}
