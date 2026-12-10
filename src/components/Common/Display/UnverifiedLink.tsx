import { useState, type ReactNode } from "react";
import styled from "styled-components";
import { IPFS_GATEWAY_URL } from "config/ipfs";
import { IMAGE_GATEWAY } from "utils/ipfs";
import { parseUrl } from "utils/urlValidation";

const LinkButton = styled.button`
  all: unset;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  color: ${({ theme }) => theme.colors.primaryBlue};
  overflow-wrap: anywhere;

  &:focus-visible {
    outline: 2px solid ${({ theme }) => theme.colors.primaryBlue};
    outline-offset: 2px;
  }
`;

const UnverifiedText = styled.span`
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  color: ${({ theme }) => theme.colors.secondaryText};
  overflow-wrap: anywhere;
  user-select: text;
`;

const GATEWAY_ORIGINS = [IMAGE_GATEWAY, IPFS_GATEWAY_URL].map(
  (gateway) => parseUrl(gateway)?.origin
);

const MAX_LINK_CHARS = 2048;
const PREVIEW_CHARS = 120;
const EXPANDED_CHARS = 10_000;

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max)}…` : text;

const toExternalHttpsUrl = (value: string): URL | null => {
  if (value.length > MAX_LINK_CHARS) return null;
  const url = parseUrl(value.trim());
  return url?.protocol === "https:" &&
    !url.username &&
    !url.password &&
    !GATEWAY_ORIGINS.includes(url.origin)
    ? url
    : null;
};

interface Props {
  //A stored reference that is not a valid IPFS reference.
  value?: string | null;
  className?: string;
  children: ReactNode;
}

//An https link to another site opens only after a confirm naming its host; anything else is shown as text.
export default function UnverifiedLink({ value, className, children }: Props) {
  const [expandedValue, setExpandedValue] = useState<string | null>(null);
  //The value comes from JSON another party stored on IPFS, so at runtime it may not be a string.
  if (typeof value !== "string" || !/\S/.test(value)) return null;

  const url = toExternalHttpsUrl(value);
  if (!url) {
    const isExpanded = expandedValue === value;
    return (
      <UnverifiedText className={className}>
        {children}
        <span>{`(Link could not be verified: ${clip(
          value,
          isExpanded ? EXPANDED_CHARS : PREVIEW_CHARS
        )})`}</span>
        {!isExpanded && value.length > PREVIEW_CHARS ? (
          <LinkButton type="button" onClick={() => setExpandedValue(value)}>
            Show full link
          </LinkButton>
        ) : null}
        <LinkButton
          type="button"
          onClick={() => navigator.clipboard?.writeText(value).catch(() => {})}
        >
          Copy link
        </LinkButton>
      </UnverifiedText>
    );
  }

  const handleClick = () => {
    const confirmed = window.confirm(
      `This link opens ${url.host}, an external site that Kleros has not verified. Continue?`
    );
    if (confirmed) window.open(url.href, "_blank", "noopener,noreferrer");
  };

  return (
    <LinkButton type="button" className={className} onClick={handleClick}>
      {children}
    </LinkButton>
  );
}
