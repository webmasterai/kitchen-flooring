import { siteConfig } from "@/lib/content";
import {
  IconClock,
  IconFacebook,
  IconInstagram,
  IconPhone,
  IconPin,
} from "@/components/icons/Icons";

export function TopStrip() {
  const { contact, social, maps, announcementBar } = siteConfig;

  // Read location and hours with fallback to core CMS contact settings
  const locationText = announcementBar?.locationText || contact.fullAddress;
  const hoursText = announcementBar?.hoursText || contact.hoursNote;
  const cityState =
    contact.city && contact.state ? `${contact.city}, ${contact.state}` : locationText;

  return (
    <div className="bg-black text-white">
      <div className="container-site flex items-center justify-between gap-2 py-1 text-[11px] tracking-[0.06em] sm:py-1.5 sm:text-xs">
        {/* Left Side: Mobile/Tablet Phone (where header phone is hidden) + Address */}
        <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
          {/* Phone Link: Visible on mobile and tablet where header phone is hidden (< xl) */}
          <a
            href={`tel:${contact.phoneTel}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded py-1 px-1.5 -mx-1.5 font-bold text-white transition-colors hover:text-white/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white active:bg-white/10 xl:hidden min-h-[32px]"
            aria-label={`Call Kitchen & Flooring Depot at ${contact.phoneDisplay}`}
            title={`Call ${contact.phoneDisplay}`}
          >
            <IconPhone className="h-3.5 w-3.5 shrink-0 text-white" size={14} />
            <span className="whitespace-nowrap">{contact.phoneDisplay}</span>
          </a>

          {/* Divider between Phone and Address on tablet (< xl and >= sm) */}
          <span
            className="hidden sm:inline-block h-3 w-px bg-white/20 xl:hidden"
            aria-hidden="true"
          />

          {/* Address Link (Full Address): Shown on sm and above */}
          <a
            href={maps.googleMapsSearch}
            className="hidden sm:inline-flex max-w-full items-center gap-1.5 py-0.5 text-white/95 hover:text-white truncate"
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Visit Kitchen & Flooring Depot at ${locationText}`}
          >
            <IconPin className="h-3.5 w-3.5 shrink-0 text-white" />
            <span className="truncate">{locationText}</span>
          </a>
        </div>

        {/* Right Side: Compact Location on mobile (< sm), Hours (md+), Social Links (sm+) */}
        <div className="flex items-center gap-2.5 sm:gap-4 shrink-0">
          {/* Compact City/State on mobile (< sm) so location is still reachable without crowding */}
          <a
            href={maps.googleMapsSearch}
            className="inline-flex sm:hidden items-center gap-1 rounded py-1 px-1 -mx-1 text-white/85 hover:text-white transition-colors min-h-[32px]"
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Showroom location: ${locationText}`}
          >
            <IconPin className="h-3.5 w-3.5 shrink-0 text-white/80" />
            <span className="whitespace-nowrap text-[11px]">{cityState}</span>
          </a>

          {/* Hours note: Shown on tablet / desktop (md+) */}
          <p className="hidden md:inline-flex items-center gap-1.5 py-0.5 text-white/95 whitespace-nowrap">
            <IconClock className="h-3.5 w-3.5 shrink-0 text-white" />
            <span>{hoursText}</span>
          </p>

          {/* Social Icons: Shown on sm+ */}
          <div className="hidden sm:flex items-center gap-2">
            <a
              href={social.facebook}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-white/40 text-white hover:bg-white/10 sm:h-7 sm:w-7"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Kitchen & Flooring Depot on Facebook"
            >
              <IconFacebook className="h-3.5 w-3.5" />
            </a>
            <a
              href={social.instagram}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-white/40 text-white hover:bg-white/10 sm:h-7 sm:w-7"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Kitchen & Flooring Depot on Instagram"
            >
              <IconInstagram className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
