import Link from "next/link";
import type { ComponentProps } from "react";

type Variant = "primary" | "secondary" | "ghost" | "link";

const variants: Record<Variant, string> = {
  primary:
    "inline-flex items-center justify-center gap-2 bg-[#028051] text-white px-5 py-3 text-sm font-semibold tracking-wide transition-all duration-200 hover:bg-[#016641] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#028051]",
  secondary:
    "inline-flex items-center justify-center gap-2 border border-[#028051] text-[#028051] px-5 py-3 text-sm font-semibold tracking-wide transition-all duration-200 hover:bg-[#028051] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#028051]",
  ghost:
    "inline-flex items-center justify-center gap-2 text-[#000000] text-sm font-semibold tracking-wide transition-colors duration-200 hover:text-[#028051]",
  link: "inline-flex items-center gap-2 text-[#028051] font-semibold underline underline-offset-4 decoration-[#028051]/40 hover:decoration-[#016641] hover:text-[#016641] transition-colors duration-200",
};

type Props = ComponentProps<typeof Link> & {
  variant?: Variant;
  className?: string;
};

export function ButtonLink({
  variant = "primary",
  className = "",
  children,
  ...props
}: Props) {
  let content = children;
  if (typeof children === "string" && children.includes("→")) {
    const parts = children.split("→");
    content = (
      <>
        <span>{parts[0].trim()}</span>
        <span
          className="inline-block transition-transform duration-200 ease-out group-hover:translate-x-1 group-focus-visible:translate-x-1"
          aria-hidden="true"
        >
          →
        </span>
      </>
    );
  }

  return (
    <Link className={`group ${variants[variant]} ${className}`} {...props}>
      {content}
    </Link>
  );
}
