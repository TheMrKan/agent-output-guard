import { memo, useState, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { type Options } from "rehype-sanitize";
import { checkLink } from "./linkPolicy";

// Only keep alt text for images. No source, style, custom ID or event
// attribute from a message is ever passed to the browser.
const schema: Options = {
  tagNames: [
    "p", "br", "hr", "strong", "b", "em", "i", "del", "s", "blockquote", "pre", "code",
    "h1", "h2", "h3", "h4", "h5", "h6", "ol", "ul", "li", "table", "thead", "tbody",
    "tfoot", "tr", "td", "th", "a", "img"
  ],
  attributes: { a: ["href"], img: ["alt"], ol: ["start"] },
  protocols: { href: ["http", "https"] },
  strip: ["script", "style", "iframe", "object", "embed", "svg", "math", "form", "template"]
};

const reasons = {
  scheme: "Нужен полный адрес с http или https",
  invalid: "Некорректный адрес",
  credentials: "В адресе указаны данные для входа",
  external: "Сайт вне списка доверенных",
  port: "Нестандартный порт",
  http: "Соединение без шифрования"
};

function AnswerLink({ href, children }: { href?: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const decision = checkLink(href);
  if (decision.action === "block") {
    // The label of a bare URL can itself contain a password.
    return <span className="answer-blocked" data-reason={decision.reason}>
      {decision.host ? <bdi>{decision.host}</bdi> : "Ссылка"}{" — переход отключён. "}
      {reasons[decision.reason]}
    </span>;
  }

  const { url } = decision;
  const label = typeof children === "string" && children === href ? url.href : children;
  const destination = <bdi dir="ltr">{url.host}</bdi>;
  if (decision.action === "allow") {
    return <a href={url.href} target="_blank" rel="noopener noreferrer" data-reason={decision.reason}>
      {label || destination}{label && label !== url.href && <> ({destination})</>}
    </a>;
  }

  // The original URL is not an anchor, so middle-click and the context
  // menu cannot skip the confirmation. The native dialog also handles Esc.
  return <>
    <button className="button-link answer-external" type="button" data-reason={decision.reason}
      onClick={() => setOpen(true)}>
      {label && label !== url.href && <><bdi>{label}</bdi>{" · "}</>}{destination} ↗
    </button>
    {open && createPortal(<dialog ref={(element) => {
      dialog.current = element;
      if (element && !element.open) element.showModal();
    }} onClose={() => setOpen(false)} className="answer-dialog" aria-label="Подтверждение перехода">
      <strong>Открыть {destination}?</strong>
      <span>{reasons[decision.reason]}</span>
      <bdi dir="ltr">{url.href}</bdi>
      <span className="answer-actions">
        <button type="button" className="button-secondary" onClick={() => dialog.current?.close()}>
          Отмена
        </button>
        <button type="button" onClick={() => {
          dialog.current?.close();
          window.open(url.href, "_blank", "noopener,noreferrer");
        }}>Перейти</button>
      </span>
    </dialog>, document.body)}
  </>;
}

const components: Components = {
  a: AnswerLink,
  img: ({ alt }) => <span className="answer-image">Изображение скрыто{alt && ` · ${alt}`}</span>,
  table: ({ children }) => <div className="answer-table"><table>{children}</table></div>
};

export const AssistantAnswer = memo(function AssistantAnswer({ content }: { content: string }) {
  return <div className="assistant-answer">
    <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw, [rehypeSanitize, schema]]}
      components={components}>{content}</Markdown>
  </div>;
});
