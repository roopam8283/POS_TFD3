"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  fetchGuestRooms,
  fetchMe,
  fetchRoomPhotoBlob,
  isManagerRole,
  type GuestRoomTypeView,
  type GuestViewSettings,
} from "../../../lib/api";
import { handleBootFailure } from "../../../lib/boot";
import { formatGuestPrice } from "../../../lib/guest-labels";
import { getSessionToken } from "../../../lib/session";

function PosterPhoto({ photoId, caption }: { photoId: string; caption: string }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    void fetchRoomPhotoBlob(photoId).then((blob) => {
      if (cancelled) {
        return;
      }
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [photoId]);

  if (!url) {
    return <div className="h-48 w-full rounded bg-stone-200" />;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt={caption || "Room photo"} className="h-48 w-full rounded object-cover" />
  );
}

export default function RoomPosterPage() {
  const router = useRouter();
  const [settings, setSettings] = useState<GuestViewSettings | null>(null);
  const [roomTypes, setRoomTypes] = useState<GuestRoomTypeView[]>([]);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    async function boot(): Promise<void> {
      if (!getSessionToken()) {
        router.replace("/");
        return;
      }
      try {
        const me = await fetchMe();
        if (!isManagerRole(me.user.role)) {
          router.replace("/menu");
          return;
        }
        const catalog = await fetchGuestRooms();
        setSettings(catalog.settings);
        setRoomTypes(catalog.roomTypes);
        setReady(true);
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      }
    }
    void boot();
  }, [router]);

  if (!ready) {
    return (
      <main className="min-h-screen bg-stone-100 p-6">
        <p className="text-lg">{error || "Loading…"}</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-white p-6 text-stone-900">
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Room poster</h1>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/manager/room-photos")}
          >
            Back
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-stone-900 px-6 text-lg text-white"
            onClick={() => window.print()}
          >
            Print poster
          </button>
        </div>
      </div>
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}
      <header className="mb-6 border-b border-stone-300 pb-4">
        <p className="text-4xl font-semibold">Our rooms</p>
        {settings?.guestNotice || settings?.guestPhone ? (
          <p className="mt-2 text-lg">
            {[settings.guestNotice, settings.guestPhone].filter(Boolean).join(" · ")}
          </p>
        ) : null}
      </header>
      {roomTypes.length === 0 ? (
        <p className="text-lg">No room types to print.</p>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          {roomTypes.map((roomType) => {
            const cover = roomType.photos[0];
            return (
              <article key={roomType.id} className="break-inside-avoid rounded-lg border p-4">
                {cover ? (
                  <PosterPhoto photoId={cover.id} caption={cover.caption} />
                ) : (
                  <div className="flex h-48 items-center justify-center rounded bg-stone-100">
                    Photos coming soon
                  </div>
                )}
                <h2 className="mt-3 text-2xl font-semibold">{roomType.name}</h2>
                {roomType.description ? (
                  <p className="mt-2 text-lg">{roomType.description}</p>
                ) : null}
                {roomType.price ? (
                  <p className="mt-2 text-xl">
                    {formatGuestPrice(
                      roomType.price.minPaise,
                      roomType.price.maxPaise,
                      "en",
                    )}{" "}
                    per night {roomType.price.includesTax ? "inclusive" : "+ GST"}
                  </p>
                ) : null}
                <p className="mt-2">Max guests: {roomType.maxGuests}</p>
                {roomType.amenities.length > 0 ? (
                  <p className="mt-2">{roomType.amenities.join(" · ")}</p>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
