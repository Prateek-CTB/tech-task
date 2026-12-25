// One guest review, in English with the guest's own words behind a click.

import { Languages, ThumbsDown, ThumbsUp } from "lucide-react";
import { count, day } from "../lib/format";
import { PROPERTIES, URGENT_PROBLEMS, type Review } from "../lib/report";
import { Score, TopicIcon } from "./bits";

const languages = new Intl.DisplayNames("en-AU", { type: "language" });

function Comment({ title, liked, disliked }: { title: string; liked: string; disliked: string }) {
  return (
    <>
      {title && <h3>{title}</h3>}
      {liked && <p className="said positive"><ThumbsUp size={16} aria-hidden /><span><b className="sr-only">Liked: </b>{liked}</span></p>}
      {disliked && <p className="said negative"><ThumbsDown size={16} aria-hidden /><span><b className="sr-only">Disliked: </b>{disliked}</span></p>}
    </>
  );
}

/** The brief version is for lists of complaints, so it leaves out what the guest liked. */
export function ReviewCard({ review: r, brief = false }: { review: Review; brief?: boolean }) {
  const english = r.translation;
  const topics = [...r.complaints.map((topic) => ({ topic, kind: "negative" })),
    ...(brief ? [] : r.praise).filter((topic) => !r.complaints.includes(topic)).map((topic) => ({ topic, kind: "positive" }))];
  const urgent = r.problems.filter((p) => URGENT_PROBLEMS.includes(p));
  const details = brief ? [] : r.problems.filter((p) => !urgent.includes(p));
  const stay = [r.traveller, r.room, r.nights && count(r.nights, "night"), r.stayMonth && `stayed ${r.stayMonth}`];
  return (
    <article className={brief ? "review brief" : "review"}>
      <header>
        <Score value={r.score} />
        <p><b>{PROPERTIES[r.property]}</b><span>{day(r.date, true)}{r.country && ` · ${r.country}`}</span></p>
      </header>
      <Comment title={english?.title || r.title} liked={brief ? "" : english?.liked || r.liked} disliked={english?.disliked || r.disliked} />
      {!r.liked && !r.disliked && <p className="note">The guest left a score without a comment.</p>}
      {english && (brief ? (
        <p className="translated"><Languages size={14} aria-hidden />Translated from {languages.of(english.language)}</p>
      ) : (
        <details className="original">
          <summary className="translated"><Languages size={14} aria-hidden />Translated from {languages.of(english.language)}. Show original</summary>
          <div lang={english.language}><Comment title={r.title} liked={r.liked} disliked={r.disliked} /></div>
        </details>
      ))}
      {!brief && <p className="note">{stay.filter(Boolean).join(" · ")}</p>}
      {topics.length + r.problems.length > 0 && (
        <ul className="tags" aria-label="Topics">
          {urgent.map((p) => <li key={p} className="urgent"><TopicIcon topic={p} size={13} />{p}<span className="sr-only">, needs checking</span></li>)}
          {topics.slice(0, brief ? 3 : undefined).map(({ topic, kind }) => (
            <li key={topic} className={kind}>
              <TopicIcon topic={topic} size={13} />{topic}<span className="sr-only">{kind === "negative" ? ", complaint" : ", praise"}</span>
            </li>
          ))}
          {details.map((p) => <li key={p} className="detail"><TopicIcon topic={p} size={13} />{p}</li>)}
        </ul>
      )}
    </article>
  );
}
