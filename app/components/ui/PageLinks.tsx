// Adapté de shadcn/ui (new-york-v4/pagination), MIT, docs/licences/shadcn-ui.txt.
// Le lien React Router conserve une vraie adresse, y compris sans JavaScript.
import { usePagination } from "@mantine/hooks";
import { ChevronLeftIcon, ChevronRightIcon, MoreHorizontalIcon } from "lucide-react";
import { useEffect, useRef, type ComponentProps } from "react";
import { Link, useLocation, useNavigationType } from "react-router";
import { reveal } from "../../lib/mouvement";
import { pageSearch, type PageInfo } from "../../lib/pagination";
import { useT } from "../../i18n/react";

function Pagination(props: ComponentProps<"nav">) {
  return <nav data-slot="pagination" {...props} />;
}

function PaginationContent(props: ComponentProps<"ul">) {
  return <ul data-slot="pagination-content" {...props} />;
}

function PaginationItem(props: ComponentProps<"li">) {
  return <li data-slot="pagination-item" {...props} />;
}

type LinkProps = ComponentProps<typeof Link> & { isActive?: boolean };

function PaginationLink({ isActive, ...props }: LinkProps) {
  return <Link className="page-link" aria-current={isActive ? "page" : undefined} data-slot="pagination-link" {...props} />;
}

function PaginationPrevious(props: LinkProps) {
  const { t } = useT();

  return (
    <PaginationLink aria-label={t("Page précédente")} rel="prev" {...props}>
      <ChevronLeftIcon aria-hidden="true" size={18} />
    </PaginationLink>
  );
}

function PaginationNext(props: LinkProps) {
  const { t } = useT();

  return (
    <PaginationLink aria-label={t("Page suivante")} rel="next" {...props}>
      <ChevronRightIcon aria-hidden="true" size={18} />
    </PaginationLink>
  );
}

function PaginationEllipsis() {
  return (
    <span aria-hidden="true" data-slot="pagination-ellipsis">
      <MoreHorizontalIcon size={16} />
    </span>
  );
}

export function PageLinks({ page, label, target }: { page: PageInfo; label: string; target: string }) {
  const { t } = useT();
  const location = useLocation();
  const navigationType = useNavigationType();
  const { current, count, key } = page;
  const { range } = usePagination({ total: count, page: current });
  const pointer = useRef(false);
  const hash = "#" + target;

  useEffect(() => {
    if (location.hash === hash && navigationType === "PUSH") {
      const list = document.getElementById(target);
      list?.focus({ preventScroll: true });
      if (pointer.current) reveal(list, "page");
    }
    pointer.current = false;
  }, [location.key, location.hash, navigationType, hash, target]);

  if (count < 2) return null;

  const to = (n: number) => ({ pathname: location.pathname, search: pageSearch(location.search, key, n), hash });

  return (
    <Pagination aria-label={label} onClick={(event) => { pointer.current = event.detail > 0; }}>
      <PaginationContent>
        {current > 1 && <PaginationItem><PaginationPrevious to={to(current - 1)} /></PaginationItem>}
        {range.map((item, index) => (
          <PaginationItem key={item === "dots" ? "gap-" + index : item} className="page-number">
            {item === "dots" ? <PaginationEllipsis /> : (
              <PaginationLink to={to(item)} isActive={current === item} aria-label={t("Page {v1}", { v1: item })}>
                {item}
              </PaginationLink>
            )}
          </PaginationItem>
        ))}
        <PaginationItem className="page-position">
          <span role="status">{t("Page {v1} / {length}", { v1: current, length: count })}</span>
        </PaginationItem>
        {current < count && <PaginationItem><PaginationNext to={to(current + 1)} /></PaginationItem>}
      </PaginationContent>
    </Pagination>
  );
}
