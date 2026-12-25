"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PinDots, PinPad } from "../../components/PinPad";
import { StatusBadge } from "../../components/StatusBadge";
import {
  canShowRooms,
  fetchGuestRooms,
  fetchMe,
  fetchRoomPhotoBlob,
  unlockGuestMode,
  type GuestRoomTypeView,
  type GuestViewSettings,
} from "../../lib/api";
import { handleBootFailure } from "../../lib/boot";
import { errorMessage } from "../../lib/errors";
import {
  formatGuestPrice,
  guestLabels,
  type GuestLang,
} from "../../lib/guest-labels";
import {
  canLeaveGuestMode,
  homeForRole,
  idleExpired,
  writeGuestModeActive,
} from "../../lib/guest-mode";
import { getSessionToken } from "../../lib/session";

function PhotoSlide({ photoId, caption }: { photoId: string; caption: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    setFailed(false);
    setUrl(null);
    void fetchRoomPhotoBlob(photoId)
      .then((blob) => {
        if (cancelled) {
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [photoId]);

  if (failed) {
    return (
      <div className="flex h-full min-h-64 w-full items-center justify-center bg-stone-800 text-xl">
        Photo unavailable
      </div>
    );
  }
  if (!url) {
    return <div className="h-full min-h-64 w-full bg-stone-800" />;
  }
  return (
    <figure className="flex h-full w-full flex-col">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={caption || "Room photo"}
        className="h-full max-h-[70vh] w-full object-cover"
      />
      {caption ? (
        <figcaption className="bg-black/70 px-4 py-2 text-center text-lg text-white">
          {caption}
        </figcaption>
      ) : null}
    </figure>
  );
}

export default function GuestRoomsPage() {
  const router = useRouter();
  const [role, setRole] = useState("");
  const [settings, setSettings] = useState<GuestViewSettings | null>(null);
  const [roomTypes, setRoomTypes] = useState<GuestRoomTypeView[]>([]);
  const [typeIndex, setTypeIndex] = useState(0);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [lang, setLang] = useState<GuestLang>("en");
  const [pinOpen, setPinOpen] = useState(false);
  const [idleLocked, setIdleLocked] = useState(false);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const lastActivity = useRef(Date.now());
  const labels = guestLabels(lang);
  const current = roomTypes[typeIndex] ?? null;
  const photos = current?.photos ?? [];
  const photo = photos[photoIndex] ?? null;

  const markActivity = useCallback(() => {
    lastActivity.current = Date.now();
  }, []);

  useEffect(() => {
    writeGuestModeActive(true);
    history.replaceState({ guestMode: true }, "", "/guest-rooms");
    history.pushState({ guestMode: true }, "", "/guest-rooms");

    function trapBack(): void {
      history.pushState({ guestMode: true }, "", "/guest-rooms");
    }
    window.addEventListener("popstate", trapBack);
    return () => {
      window.removeEventListener("popstate", trapBack);
    };
  }, []);

  useEffect(() => {
    async function boot(): Promise<void> {
      if (!getSessionToken()) {
        writeGuestModeActive(false);
        router.replace("/");
        return;
      }
      try {
        const me = await fetchMe();
        if (!canShowRooms(me.user.role)) {
          writeGuestModeActive(false);
          router.replace("/menu");
          return;
        }
        setRole(me.user.role);
        const catalog = await fetchGuestRooms();
        setSettings(catalog.settings);
        setRoomTypes(catalog.roomTypes);
        setReady(true);
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
        setReady(true);
      }
    }
    void boot();
  }, [router]);

  useEffect(() => {
    const events = ["pointerdown", "keydown", "touchstart"] as const;
    for (const event of events) {
      window.addEventListener(event, markActivity);
    }
    const timer = window.setInterval(() => {
      const idleMinutes = settings?.guestIdleMinutes ?? 10;
      if (idleExpired(lastActivity.current, Date.now(), idleMinutes)) {
        setIdleLocked(true);
        setPinOpen(true);
      }
    }, 5000);
    return () => {
      for (const event of events) {
        window.removeEventListener(event, markActivity);
      }
      window.clearInterval(timer);
    };
  }, [markActivity, settings?.guestIdleMinutes]);

  const badgeLabel = useMemo(() => {
    if (!current?.availability) {
      return "";
    }
    if (current.availability.badge === "available") {
      return labels.available;
    }
    if (current.availability.badge === "few_left") {
      return labels.fewLeft;
    }
    return labels.fullyBooked;
  }, [current, labels]);

  async function handleUnlock(): Promise<void> {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      await unlockGuestMode(pin);
      if (!canLeaveGuestMode(true)) {
        return;
      }
      writeGuestModeActive(false);
      setIdleLocked(false);
      router.replace(homeForRole(role));
    } catch (unlockError) {
      setPin("");
      setError(errorMessage(unlockError, "Invalid PIN"));
    } finally {
      setBusy(false);
    }
  }

  if (!ready) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-stone-950 text-white">
        <p className="text-2xl">Loading…</p>
      </main>
    );
  }

  if (!settings) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-stone-950 p-6 text-white">
        <p className="text-xl">{error || "Could not load rooms."}</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-stone-950 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <h1 className="text-3xl font-semibold">{labels.title}</h1>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-5 text-lg text-stone-900"
            onClick={() => setLang((currentLang) => (currentLang === "en" ? "hi" : "en"))}
          >
            {labels.language}
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-stone-700 px-5 text-lg"
            onClick={() => {
              setPinOpen(true);
              setPin("");
              setError("");
            }}
          >
            {labels.leave}
          </button>
        </div>
      </div>

      {settings.guestNotice ? (
        <p className="px-4 pb-1 text-lg text-stone-200">{settings.guestNotice}</p>
      ) : null}
      {settings.guestPhone ? (
        <p className="px-4 pb-3 text-lg text-stone-200">{settings.guestPhone}</p>
      ) : null}

      {roomTypes.length === 0 ? (
        <p className="px-4 text-xl">No rooms to show.</p>
      ) : (
        <div className="flex gap-3 overflow-x-auto px-4 pb-4">
          {roomTypes.map((roomType, index) => (
            <button
              key={roomType.id}
              type="button"
              className={`min-h-14 shrink-0 rounded-lg px-5 text-lg ${
                index === typeIndex ? "bg-white text-stone-900" : "bg-stone-800"
              }`}
              onClick={() => {
                setTypeIndex(index);
                setPhotoIndex(0);
              }}
            >
              {roomType.name}
            </button>
          ))}
        </div>
      )}

      {current ? (
        <section className="grid gap-4 px-4 pb-8 lg:grid-cols-[2fr_1fr]">
          <div className="overflow-hidden rounded-xl bg-black">
            {photo ? (
              <PhotoSlide photoId={photo.id} caption={photo.caption} />
            ) : (
              <div className="flex min-h-64 items-center justify-center text-2xl">
                {labels.noPhotos}
              </div>
            )}
            {photos.length > 1 ? (
              <div className="flex items-center justify-between gap-3 p-3">
                <p className="min-w-16 text-center text-lg">
                  {photoIndex + 1} / {photos.length}
                </p>
                <button
                  type="button"
                  className="min-h-14 flex-1 rounded-lg bg-stone-800 text-xl"
                  onClick={() =>
                    setPhotoIndex((index) =>
                      index === 0 ? photos.length - 1 : index - 1,
                    )
                  }
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="min-h-14 flex-1 rounded-lg bg-stone-800 text-xl"
                  onClick={() =>
                    setPhotoIndex((index) =>
                      index === photos.length - 1 ? 0 : index + 1,
                    )
                  }
                >
                  ›
                </button>
              </div>
            ) : null}
          </div>

          <div className="rounded-xl bg-stone-900 p-5">
            <h2 className="text-3xl font-semibold">{current.name}</h2>
            {current.description ? (
              <p className="mt-3 text-xl text-stone-200">{current.description}</p>
            ) : null}
            {current.price ? (
              <p className="mt-4 text-5xl font-semibold">
                {formatGuestPrice(
                  current.price.minPaise,
                  current.price.maxPaise,
                  lang,
                )}{" "}
                <span className="text-xl text-stone-300">
                  {labels.perNight}{" "}
                  {current.price.includesTax ? labels.inclusive : labels.plusGst}
                </span>
              </p>
            ) : null}
            <p className="mt-3 text-xl">
              {labels.maxGuests}: {current.maxGuests}
            </p>
            {current.availability ? (
              <div className="mt-3 flex flex-wrap items-center gap-3 text-3xl">
                <StatusBadge
                  status={current.availability.badge}
                  label={badgeLabel}
                />
                {current.availability.freeCount !== null
                  ? `${current.availability.freeCount} ${
                      current.availability.freeCount === 1
                        ? labels.roomFree
                        : labels.roomsFree
                    }`
                  : null}
              </div>
            ) : null}
            {current.amenities.length > 0 ? (
              <div className="mt-4">
                <p className="text-lg text-stone-300">{labels.amenities}</p>
                <p className="text-xl">{current.amenities.join(" · ")}</p>
              </div>
            ) : null}
            {current.roomNumbers.length > 0 ? (
              <p className="mt-4 text-xl">
                {labels.rooms}: {current.roomNumbers.join(", ")}
              </p>
            ) : null}
          </div>
        </section>
      ) : null}

      {pinOpen ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-black/80 p-4 sm:items-center">
          <div className="my-4 w-full max-w-sm rounded-xl bg-white p-5 text-stone-900">
            <p className="mb-3 text-center text-xl">{labels.enterPin}</p>
            <PinDots value={pin} />
            {error ? (
              <p className="mb-3 text-center text-lg text-red-700">{error}</p>
            ) : null}
            <div className="flex justify-center">
              <PinPad
                value={pin}
                onChange={(next) => {
                  markActivity();
                  setError("");
                  setPin(next);
                }}
              />
            </div>
            <button
              type="button"
              className="mt-4 min-h-16 w-full rounded-lg bg-stone-900 text-xl text-white disabled:bg-stone-400"
              disabled={pin.length < 4 || busy}
              onClick={() => {
                void handleUnlock();
              }}
            >
              {labels.unlock}
            </button>
            {idleLocked ? null : (
              <button
                type="button"
                className="mt-3 min-h-14 w-full rounded-lg bg-canvas text-lg"
                onClick={() => {
                  setPinOpen(false);
                  setPin("");
                  setError("");
                  markActivity();
                }}
              >
                {labels.cancel}
              </button>
            )}
          </div>
        </div>
      ) : null}
    </main>
  );
}
