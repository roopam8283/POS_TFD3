"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  deactivateRoomPhoto,
  deleteRoomPhoto,
  fetchManagerRoomPhotos,
  fetchManagerRooms,
  fetchMe,
  fetchRoomPhotoBlob,
  fetchRoomTypes,
  isManagerRole,
  reactivateRoomPhoto,
  reorderRoomPhotos,
  setRoomPhotoCover,
  updateRoomPhoto,
  updateRoomType,
  uploadRoomPhoto,
  type RoomPhotoView,
  type RoomTypeView,
  type RoomView,
} from "../../../lib/api";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { handleBootFailure } from "../../../lib/boot";
import { errorMessage } from "../../../lib/errors";
import { integerInput } from "../../../lib/input";
import { getSessionToken } from "../../../lib/session";

const PRESET_AMENITIES = ["AC", "Wi-Fi", "Hot water", "TV", "Geyser"];

function PhotoThumb({ photoId }: { photoId: string }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    void fetchRoomPhotoBlob(photoId, true).then((blob) => {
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
    return <div className="h-24 w-32 rounded bg-stone-200" />;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="Room photo" className="h-24 w-32 rounded object-cover" />
  );
}

export default function RoomPhotosPage() {
  const router = useRouter();
  const [roomTypes, setRoomTypes] = useState<RoomTypeView[]>([]);
  const [rooms, setRooms] = useState<RoomView[]>([]);
  const [photos, setPhotos] = useState<RoomPhotoView[]>([]);
  const [roomTypeId, setRoomTypeId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [description, setDescription] = useState("");
  const [amenities, setAmenities] = useState<string[]>([]);
  const [amenityDraft, setAmenityDraft] = useState("");
  const [maxGuests, setMaxGuests] = useState("2");
  const [caption, setCaption] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const selectedType = roomTypes.find((row) => row.id === roomTypeId) ?? null;
  const typeRooms = rooms.filter((room) => room.roomTypeId === roomTypeId);
  const visiblePhotos = useMemo(
    () =>
      photos.filter((photo) =>
        roomId ? photo.roomId === roomId : photo.roomId === null,
      ),
    [photos, roomId],
  );

  async function loadAll(nextTypeId?: string): Promise<void> {
    const [types, roomList] = await Promise.all([
      fetchRoomTypes(),
      fetchManagerRooms(),
    ]);
    setRoomTypes(types.roomTypes);
    setRooms(roomList.rooms);
    const selected = nextTypeId || roomTypeId || types.roomTypes[0]?.id || "";
    setRoomTypeId(selected);
    const type = types.roomTypes.find((row) => row.id === selected);
    if (type) {
      setDescription(type.description);
      setAmenities(type.amenities);
      setMaxGuests(String(type.maxGuests));
    }
    if (selected) {
      const photoList = await fetchManagerRoomPhotos({ roomTypeId: selected });
      setPhotos(photoList.photos);
    }
  }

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
        await loadAll();
        setReady(true);
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
        setReady(true);
      }
    }
    void boot();
    // Load once on first open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  async function handleSaveCopy(): Promise<void> {
    if (!selectedType) {
      return;
    }
    const guests = Number(maxGuests);
    if (!Number.isInteger(guests) || guests < 1) {
      setError("Enter max guests as a whole number.");
      return;
    }
    try {
      await updateRoomType(selectedType.id, {
        description,
        amenities,
        maxGuests: guests,
      });
      await loadAll(selectedType.id);
      setError("");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Save failed");
    }
  }

  async function handleUpload(file: File | undefined): Promise<void> {
    if (!file || !roomTypeId || busy) {
      return;
    }
    setBusy(true);
    const form = new FormData();
    form.set("roomTypeId", roomTypeId);
    if (roomId) {
      form.set("roomId", roomId);
    }
    form.set("caption", caption);
    form.set("file", file);
    try {
      await uploadRoomPhoto(form);
      setCaption("");
      await loadAll(roomTypeId);
      setError("");
    } catch (uploadError) {
      setError(errorMessage(uploadError, "Upload failed"));
    } finally {
      setBusy(false);
    }
  }

  async function movePhoto(photoId: string, direction: -1 | 1): Promise<void> {
    const ids = visiblePhotos.map((photo) => photo.id);
    const index = ids.indexOf(photoId);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= ids.length) {
      return;
    }
    const swapped = [...ids];
    const current = swapped[index];
    const other = swapped[next];
    if (!current || !other) {
      return;
    }
    swapped[index] = other;
    swapped[next] = current;
    await reorderRoomPhotos(swapped);
    await loadAll(roomTypeId);
  }

  if (!ready) {
    return (
      <main className="min-h-screen bg-canvas p-6">
        <p className="text-lg">Loading…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-canvas p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Room photos</h1>
        <button
          type="button"
          className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
          onClick={() => router.push("/manager/menu")}
        >
          Back
        </button>
        <button
          type="button"
          className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
          onClick={() => router.push("/manager/room-poster")}
        >
          Room poster
        </button>
      </div>
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}

      <div className="mb-6 flex flex-wrap gap-3">
        {roomTypes.map((roomType) => (
          <button
            key={roomType.id}
            type="button"
            className={`min-h-14 rounded-lg px-6 text-lg shadow ${
              roomType.id === roomTypeId ? "bg-accent text-on-accent" : "bg-white"
            }`}
            onClick={() => {
              setRoomId("");
              void loadAll(roomType.id);
            }}
          >
            {roomType.name}
          </button>
        ))}
      </div>

      {selectedType ? (
        <section className="mb-6 rounded-lg bg-white p-4 shadow">
          <h2 className="mb-3 text-2xl">Guest text</h2>
          <label className="mb-3 block text-lg">
            Description
            <textarea
              className="mt-1 min-h-24 w-full rounded border p-3"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <p className="mb-2 text-lg">Amenities</p>
          <div className="mb-3 flex flex-wrap gap-2">
            {PRESET_AMENITIES.map((amenity) => (
              <button
                key={amenity}
                type="button"
                className={`min-h-12 rounded-lg px-4 text-lg ${
                  amenities.includes(amenity)
                    ? "bg-accent text-on-accent"
                    : "bg-canvas"
                }`}
                onClick={() =>
                  setAmenities((current) =>
                    current.includes(amenity)
                      ? current.filter((item) => item !== amenity)
                      : [...current, amenity],
                  )
                }
              >
                {amenity}
              </button>
            ))}
          </div>
          <div className="mb-3 flex flex-wrap gap-2">
            <input
              className="min-h-12 flex-1 rounded border px-3 text-lg"
              value={amenityDraft}
              onChange={(event) => setAmenityDraft(event.target.value)}
              placeholder="Add amenity"
            />
            <button
              type="button"
              className="min-h-12 rounded-lg bg-stone-900 px-4 text-lg text-white"
              onClick={() => {
                const next = amenityDraft.trim();
                if (next && !amenities.includes(next)) {
                  setAmenities((current) => [...current, next]);
                }
                setAmenityDraft("");
              }}
            >
              Add
            </button>
          </div>
          <label className="mb-3 block text-lg">
            Max guests
            <input
              className="mt-1 min-h-12 w-32 rounded border px-3"
              value={maxGuests}
              inputMode="numeric"
              onChange={(event) => setMaxGuests(integerInput(event.target.value, 3))}
            />
          </label>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-accent px-6 text-lg text-on-accent"
            onClick={() => {
              void handleSaveCopy();
            }}
          >
            Save guest text
          </button>
        </section>
      ) : null}

      <section className="rounded-lg bg-white p-4 shadow">
        <h2 className="mb-3 text-2xl">Photos</h2>
        <label className="mb-3 block text-lg">
          Room
          <select
            className="mt-1 min-h-12 w-full rounded border px-3"
            value={roomId}
            onChange={(event) => setRoomId(event.target.value)}
          >
            <option value="">All rooms of this type</option>
            {typeRooms.map((room) => (
              <option key={room.id} value={room.id}>
                {room.number}
              </option>
            ))}
          </select>
        </label>
        <label className="mb-3 block text-lg">
          Caption
          <input
            className="mt-1 min-h-12 w-full rounded border px-3"
            value={caption}
            onChange={(event) => setCaption(event.target.value)}
          />
        </label>
        <label className="mb-4 block text-lg">
          Upload JPEG, PNG, or WebP up to 8 MB
          <input
            className="mt-2 block w-full text-lg"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              void handleUpload(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        </label>

        {visiblePhotos.length === 0 ? (
          <p className="text-lg text-stone-600">No photos for this selection.</p>
        ) : null}
        {visiblePhotos.map((photo, index) => (
          <div
            key={photo.id}
            className="mb-3 flex flex-wrap items-center gap-3 rounded border p-3"
          >
            <PhotoThumb photoId={photo.id} />
            <div className="min-w-48 flex-1">
              <input
                className="min-h-12 w-full rounded border px-3"
                defaultValue={photo.caption}
                onBlur={(event) => {
                  void updateRoomPhoto(photo.id, {
                    caption: event.target.value,
                  }).then(() => loadAll(roomTypeId));
                }}
              />
              <p className="mt-1 text-stone-600">
                {photo.isCover ? "Cover" : "Photo"} ·{" "}
                {photo.isActive ? "Active" : "Hidden"}
              </p>
            </div>
            <button
              type="button"
              className="min-h-12 rounded-lg bg-canvas px-4"
              disabled={index === 0}
              onClick={() => {
                void movePhoto(photo.id, -1);
              }}
            >
              Up
            </button>
            <button
              type="button"
              className="min-h-12 rounded-lg bg-canvas px-4"
              disabled={index === visiblePhotos.length - 1}
              onClick={() => {
                void movePhoto(photo.id, 1);
              }}
            >
              Down
            </button>
            <button
              type="button"
              className="min-h-12 rounded-lg bg-canvas px-4"
              onClick={() => {
                void setRoomPhotoCover(photo.id).then(() => loadAll(roomTypeId));
              }}
            >
              Cover
            </button>
            {photo.isActive ? (
              <button
                type="button"
                className="min-h-12 rounded-lg bg-canvas px-4"
                onClick={() => {
                  void deactivateRoomPhoto(photo.id).then(() =>
                    loadAll(roomTypeId),
                  );
                }}
              >
                Deactivate
              </button>
            ) : (
              <button
                type="button"
                className="min-h-12 rounded-lg bg-canvas px-4"
                onClick={() => {
                  void reactivateRoomPhoto(photo.id).then(() =>
                    loadAll(roomTypeId),
                  );
                }}
              >
                Reactivate
              </button>
            )}
            <button
              type="button"
              className="min-h-12 rounded-lg bg-red-700 px-4 text-white"
              onClick={() => setDeleteId(photo.id)}
            >
              Delete
            </button>
          </div>
        ))}
      </section>
      <ConfirmDialog
        open={deleteId !== null}
        title="Delete this photo?"
        message="The photo will be removed from the guest gallery."
        confirmLabel="Delete"
        busy={busy}
        onCancel={() => setDeleteId(null)}
        onConfirm={() => {
          if (!deleteId) {
            return;
          }
          setBusy(true);
          void deleteRoomPhoto(deleteId)
            .then(() => loadAll(roomTypeId))
            .catch((deleteError: unknown) => {
              setError(errorMessage(deleteError, "Delete failed"));
            })
            .finally(() => {
              setBusy(false);
              setDeleteId(null);
            });
        }}
      />
    </main>
  );
}
