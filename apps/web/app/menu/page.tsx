"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  fetchMe,
  fetchMenu,
  fetchZones,
  logout,
  type AuthUser,
  type MenuCategoryView,
  type Zone,
} from "../../lib/api";
import { paiseToRupees } from "../../lib/money";
import { clearSessionToken, getSessionToken } from "../../lib/session";

export default function MenuPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [zoneId, setZoneId] = useState("");
  const [categories, setCategories] = useState<MenuCategoryView[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    async function boot(): Promise<void> {
      if (!getSessionToken()) {
        router.replace("/");
        return;
      }
      try {
        const me = await fetchMe();
        setUser(me.user);
        const zoneList = await fetchZones();
        setZones(zoneList.zones);
        const firstZone = zoneList.zones[0];
        if (firstZone) {
          setZoneId(firstZone.id);
        }
      } catch {
        clearSessionToken();
        router.replace("/");
      }
    }

    void boot();
  }, [router]);

  useEffect(() => {
    async function loadMenu(): Promise<void> {
      if (!zoneId) {
        return;
      }
      try {
        const menu = await fetchMenu(zoneId);
        setCategories(menu.categories);
        setError("");
      } catch (menuError) {
        setError(
          menuError instanceof Error ? menuError.message : "Could not load menu",
        );
      }
    }

    void loadMenu();
  }, [zoneId]);

  async function handleLogout(): Promise<void> {
    try {
      await logout();
    } catch {
      // Local logout still proceeds if the server session is already gone.
    }
    clearSessionToken();
    router.replace("/");
  }

  return (
    <main className="min-h-screen bg-stone-100 p-6">
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Menu</h1>
          {user ? (
            <p className="text-lg text-stone-600">
              {user.name} · {user.role.replace("_", " ")}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          className="min-h-14 rounded-lg bg-stone-900 px-6 text-lg text-white"
          onClick={() => {
            void handleLogout();
          }}
        >
          Logout
        </button>
      </div>

      <div className="mb-6 flex flex-wrap gap-3">
        {zones.map((zone) => (
          <button
            key={zone.id}
            type="button"
            className={`min-h-14 rounded-lg px-5 text-lg ${
              zone.id === zoneId
                ? "bg-stone-900 text-white"
                : "bg-white text-stone-900 shadow"
            }`}
            onClick={() => setZoneId(zone.id)}
          >
            {zone.name}
          </button>
        ))}
      </div>

      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}

      <div className="space-y-8">
        {categories.map((category) => (
          <section key={category.id}>
            <h2 className="mb-3 text-2xl font-semibold">{category.name}</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {category.items.map((item) => (
                <div
                  key={item.id}
                  className="flex min-h-20 items-center justify-between rounded-lg bg-white p-4 shadow"
                >
                  <div>
                    <p className="text-xl font-medium">{item.name}</p>
                    {item.isSoldOut ? (
                      <p className="text-lg font-semibold text-red-700">
                        Sold out
                      </p>
                    ) : null}
                  </div>
                  <p className="text-xl">₹{paiseToRupees(item.pricePaise)}</p>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
