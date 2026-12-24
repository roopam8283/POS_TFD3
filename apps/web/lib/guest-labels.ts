export type GuestLang = "en" | "hi";

const LABELS = {
  en: {
    title: "Our rooms",
    perNight: "per night",
    plusGst: "+ GST",
    inclusive: "inclusive",
    maxGuests: "Max guests",
    available: "Available",
    fewLeft: "Few left",
    fullyBooked: "Fully booked",
    roomsFree: "rooms free tonight",
    roomFree: "room free tonight",
    amenities: "Amenities",
    rooms: "Rooms",
    language: "हिन्दी",
    leave: "Staff exit",
    enterPin: "Enter your PIN to leave",
    unlock: "Unlock",
    cancel: "Stay",
    noPhotos: "Photos coming soon",
  },
  hi: {
    title: "हमारे कमरे",
    perNight: "प्रति रात",
    plusGst: "+ जीएसटी",
    inclusive: "सहित",
    maxGuests: "अधिकतम मेहमान",
    available: "उपलब्ध",
    fewLeft: "कुछ बचे",
    fullyBooked: "पूरे भरे",
    roomsFree: "कमरे आज रात खाली",
    roomFree: "कमरा आज रात खाली",
    amenities: "सुविधाएँ",
    rooms: "कमरे",
    language: "English",
    leave: "स्टाफ बाहर",
    enterPin: "बाहर जाने के लिए अपना पिन डालें",
    unlock: "खोलें",
    cancel: "रहें",
    noPhotos: "फ़ोटो जल्द आएँगी",
  },
} as const;

export function guestLabels(lang: GuestLang) {
  return LABELS[lang];
}

export function formatGuestPrice(
  minPaise: number,
  maxPaise: number,
  lang: GuestLang,
): string {
  const format = (paise: number) =>
    new Intl.NumberFormat(lang === "hi" ? "hi-IN" : "en-IN", {
      maximumFractionDigits: 0,
    }).format(Math.round(paise / 100));
  const joiner = lang === "hi" ? " से " : " to ";
  if (minPaise === maxPaise) {
    return `₹${format(minPaise)}`;
  }
  return `₹${format(minPaise)}${joiner}₹${format(maxPaise)}`;
}
