import { Fragment, useEffect, useRef } from "react";
import type { ReactElement } from "react";
import {
  ABOUT_CLOSE_LABEL,
  ABOUT_DESCRIPTION,
  ABOUT_ENGINEERING_HEADING,
  ABOUT_ENGINEERING_LINK_LABEL,
  ABOUT_ENGINEERING_PARAGRAPHS,
  ABOUT_HEADING,
  ABOUT_LINKS,
  ABOUT_MONOSPACE_HEADING,
  ABOUT_MONOSPACE_INTRO_PREFIX,
  ABOUT_MONOSPACE_INTRO_SUFFIX,
  ABOUT_MONOSPACE_LINK_LABEL,
  ABOUT_REOPEN_LABEL,
  ABOUT_ROADMAP_LINK_LABEL,
  ABOUT_ROADMAP_NOTE_PREFIX,
  ABOUT_STAGES,
  ABOUT_STAGE_SEPARATOR,
  ABOUT_VIEW_ON_GITHUB_LABEL,
} from "../about/about-content.ts";
import { GitHubIcon } from "../ui/icons.tsx";

export interface AboutDrawerProps {
  open: boolean;
  onClose: () => void;
  onOpen: () => void;
}

export function AboutDrawer({ open, onClose, onOpen }: AboutDrawerProps): ReactElement {
  const reopenTabRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevOpenRef = useRef(open);

  useEffect(() => {
    if (prevOpenRef.current === open) {
      return;
    }
    prevOpenRef.current = open;
    if (open) {
      closeBtnRef.current?.focus();
    } else {
      reopenTabRef.current?.focus();
    }
  }, [open]);

  return (
    <>
      {open ? (
        <div className="drawer-backdrop" aria-hidden="true" onClick={onClose} />
      ) : (
        <button
          ref={reopenTabRef}
          type="button"
          className="about-reopen-tab"
          aria-controls="about-drawer"
          aria-expanded={false}
          onClick={onOpen}
        >
          {ABOUT_REOPEN_LABEL}
        </button>
      )}
      <aside
        id="about-drawer"
        className={open ? "about-drawer" : "about-drawer is-closed"}
        data-testid="about-drawer"
        aria-labelledby="about-heading"
        inert={!open}
      >
        <div className="about-header">
          <h2 id="about-heading">
            <span className="about-brand-mark" aria-hidden="true">
              ┌┐
            </span>
            {ABOUT_HEADING}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="drawer-close-btn"
            aria-label={ABOUT_CLOSE_LABEL}
            title={ABOUT_CLOSE_LABEL}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="about-scroll">
          <a
            className="about-cta"
            href={ABOUT_LINKS.studioRepo}
            target="_blank"
            rel="noreferrer"
            title="Open the monospace-studio repository on GitHub"
          >
            <span className="about-cta-icon" aria-hidden="true">
              <GitHubIcon />
            </span>
            <span className="about-cta-text">{ABOUT_VIEW_ON_GITHUB_LABEL}</span>
            <span className="about-cta-arrow" aria-hidden="true">
              ↗
            </span>
          </a>

          <p className="about-description">{ABOUT_DESCRIPTION}</p>

          <section
            className="about-section about-section-suite"
            aria-labelledby="about-monospace-heading"
          >
            <h3 id="about-monospace-heading">{ABOUT_MONOSPACE_HEADING}</h3>
            <p>
              {ABOUT_MONOSPACE_INTRO_PREFIX}
              <a
                className="text-link"
                href={ABOUT_LINKS.monospaceRepo}
                target="_blank"
                rel="noreferrer"
              >
                {ABOUT_MONOSPACE_LINK_LABEL}
              </a>
              {ABOUT_MONOSPACE_INTRO_SUFFIX}
            </p>
            <p className="about-stages">
              {ABOUT_STAGES.map((stage, index) => (
                <Fragment key={stage.label}>
                  {index > 0 ? (
                    <span className="about-stages-separator" aria-hidden="true">
                      {ABOUT_STAGE_SEPARATOR}
                    </span>
                  ) : null}
                  <span
                    className={
                      stage.state === "shipped"
                        ? "about-stage about-stage-shipped"
                        : "about-stage about-stage-active"
                    }
                  >
                    <span className="about-stage-marker" aria-hidden="true">
                      {stage.state === "shipped" ? "✓" : "●"}
                    </span>{" "}
                    {stage.label}
                  </span>
                </Fragment>
              ))}
            </p>
            <p className="about-section-link">
              {ABOUT_ROADMAP_NOTE_PREFIX}
              <a className="text-link" href={ABOUT_LINKS.roadmap} target="_blank" rel="noreferrer">
                {ABOUT_ROADMAP_LINK_LABEL}
              </a>
            </p>
          </section>

          <section
            className="about-section about-section-engineering"
            aria-labelledby="about-engineering-heading"
          >
            <h3 id="about-engineering-heading">{ABOUT_ENGINEERING_HEADING}</h3>
            {ABOUT_ENGINEERING_PARAGRAPHS.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            <p className="about-section-link">
              <a
                className="text-link"
                href={ABOUT_LINKS.engineeringDocs}
                target="_blank"
                rel="noreferrer"
              >
                {ABOUT_ENGINEERING_LINK_LABEL}
              </a>
            </p>
          </section>
        </div>
      </aside>
    </>
  );
}
