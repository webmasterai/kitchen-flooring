import Image from "next/image";

type Props = {
  eyebrow?: string;
  title: string;
  description?: string;
  imageSrc?: string;
  imageAlt?: string;
};

export function PageHero({
  eyebrow,
  title,
  description,
  imageSrc,
  imageAlt = "",
}: Props) {
  return (
    <section className="page-hero relative isolate overflow-hidden bg-neutral-900 text-white">
      {imageSrc ? (
        <>
          <Image
            src={imageSrc}
            alt={imageAlt}
            fill
            priority
            sizes="100vw"
            className="object-cover"
          />
          <div
            className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/45 to-black/20 sm:from-black/65 sm:via-black/30 sm:to-transparent"
            aria-hidden
          />
        </>
      ) : null}
      <div className="container-wide relative py-16 lg:py-24">
        {eyebrow ? (
          <p className="mb-3 text-xs font-semibold tracking-[0.16em] text-white/90 drop-shadow-sm uppercase">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="heading-display max-w-3xl text-4xl sm:text-5xl !text-white drop-shadow-md">
          {title}
        </h1>
        {description ? (
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-white/95 sm:text-lg drop-shadow-sm">
            {description}
          </p>
        ) : null}
      </div>
    </section>
  );
}
