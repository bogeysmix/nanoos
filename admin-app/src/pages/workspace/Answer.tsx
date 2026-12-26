import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** What the model wrote, with its tables and lists. HTML in it is shown as text, and it cannot load a picture. */
export function Answer({ text }: { text: string }) {
  return (
    <div className="ws-answer">
      <Markdown remarkPlugins={[remarkGfm]} disallowedElements={['img']} components={{
        a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
        table: ({ children }) => <div className="ws-table"><table>{children}</table></div>,
      }}>{text}</Markdown>
    </div>
  );
}
