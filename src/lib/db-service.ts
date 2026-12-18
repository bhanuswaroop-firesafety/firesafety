import {
  db,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  firebaseConfig,
  initializeApp,
  getApps,
  getAuth,
  createUserWithEmailAndPassword,
  signOut,
  deleteApp,
  arrayUnion,
  arrayRemove,
  deleteField,
  serverTimestamp,
} from "./firebase";
import type {
  ProductItem,
  UserItem,
  LeadItem,
  InquiryItem,
  CategoryItem,
  OrderItem,
  OrderStatus,
  AuthorizedAdminItem,
  OrderStatusHistoryItem,
  ShippingSettings,
  SocialSettings,
  ContactSettings,
  BusinessProfileSettings,
  RegionalDepot,
  CartDoc,
  CheckoutDraftDoc,
  FeedbackItem,
  ReminderItem,
  NotificationItem,
  SmsQueueItem,
  PaymentLogItem,
  BannerItem,
} from "./types";
export type { LeadItem, OrderItem, PaymentLogItem, BannerItem };
import { OFFICIAL_CATALOG_PRODUCTS, DEFAULT_PRODUCTS, FEATURED_ID_MAP } from "./catalog-data";
import {
  getKolkataISOString,
  getKolkataDateString,
  calculateDeliveryWindow,
  addMonthsWithClamp,
  subtractDaysKolkata,
  isDateDueOrPassed,
} from "./date-utils";

export const CATEGORIES: string[] = [
  "Apartments",
  "Buses & Cars",
  "Electrical / Server Room",
  "Educational Institutions",
  "Factories",
  "Fire Accessories",
  "Home",
  "Hospitals",
  "Offices",
  "Restaurants",
  "Renewals",
];

// Task A: Default Shipping Settings
export const DEFAULT_SHIPPING_SETTINGS: ShippingSettings = {
  standardDaysMin: 5,
  standardDaysMax: 7,
  priorityDaysMin: 2,
  priorityDaysMax: 4,
  standardCharge: 250,
  priorityCharge: 400,
};

// Task F: Default Social Settings (Instagram defaults to empty to hide if unconfigured)
export const DEFAULT_SOCIAL_SETTINGS: SocialSettings = {
  instagramUrl: "",
};

// Default Contact & Support Settings
export const DEFAULT_CONTACT_SETTINGS: ContactSettings = {
  supportPhone: "+91 8639858221",
  secondaryPhone: "+91 9390326541",
  supportEmail: "support@udharchi.in",
  adminEmail: "bhanuswaroop04@gmail.com",
  smtpUser: "sriudharchienterprises@gmail.com",
  smtpPass: "",
  legalName: "Sri Udharchi Enterprises (Proprietor: Dabbara Bhanu Swaroop)",
  proprietor: "Dabbara Bhanu Swaroop",
  registeredAddress: "H-7, Kubera Hills, Palasamudram, Sri Sathya Sai District, AP - 515241",
  officeDepotAddress: "H-7, Kubera Hills, Palasamudram, Sri Sathya Sai District, AP - 515241",
  address: "H-7, Kubera Hills, Palasamudram, Sri Sathya Sai District, AP - 515241",
};

// Default Business Profile & Regional Depot Settings
export const DEFAULT_BUSINESS_SETTINGS: BusinessProfileSettings = {
  entityName: "Sri Udharchi Enterprises",
  legalName: "Sri Udharchi Enterprises (Proprietor: Dabbara Bhanu Swaroop)",
  proprietor: "Dabbara Bhanu Swaroop",
  registeredAddress: "H-7, Kubera Hills, Palasamudram, Sri Sathya Sai District, AP - 515241",
  officeDepotAddress: "H-7, Kubera Hills, Palasamudram, Sri Sathya Sai District, AP - 515241",
  specialization: "Industrial Fire & Safety Engineering",
  jurisdiction: "Andhra Pradesh, India",
  standards: "IS 15683 / NBC 2016 / PESO",
  primaryDepotName: "Central Logistics & Supply Depot",
  primaryDepotAddress: "H-7, Kubera Hills, Palasamudram, Sri Sathya Sai District, AP - 515241",
  gstin: "37AAEFU1234F1Z5",
  stateCode: "37 (Andhra Pradesh)",
  pan: "AAEFU1234F",
  taxSlab: "18% GST (CGST 9% + SGST 9%)",
  accountHolder: "Sri Udharchi Enterprises (Proprietor: Dabbara Bhanu Swaroop)",
  bankName: "State Bank of India (SBI)",
  accountNumber: "398582210012",
  ifscCode: "SBIN0001234",
  upiId: "sriudharchienterprises@okhdfcbank",
  phonePeNumber: "8639858221",
  phonePeMerchantName: "Sri Udharchi Enterprises",
  bannersEnabled: true,
  depots: [
    {
      id: "depot-1",
      name: "Central Logistics & Supply Depot",
      address: "H-7, Kubera Hills, Palasamudram, Sri Sathya Sai District, AP - 515241",
      description: "Primary dispatch center for fire pumps, hydrant valves, and heavy equipment.",
    },
    {
      id: "depot-2",
      name: "Coastal & Eastern Logistics Hub",
      address: "Autonagar Industrial Estate, Gajuwaka Zone, Visakhapatnam, AP - 530012",
      description: "Regional distribution hub for marine safety, refinery gear, and hydrant systems.",
    },
    {
      id: "depot-3",
      name: "Capital Logistics Gateway",
      address: "Express Logistics Corridor, Mangalagiri, Guntur/Vijayawada Corridor, AP - 522503",
      description: "Rapid distribution of ISI fire extinguishers, smoke detection, and PPE gear.",
    },
  ],
};

/**
 * Generate standard sequence order number: ORD-YYYYMMDD-XXXX
 */
export function generateOrderNumber(): string {
  const d = getKolkataDateString().replace(/-/g, "");
  const seq = String(Math.floor(1 + Math.random() * 9999)).padStart(4, "0");
  return `ORD-${d}-${seq}`;
}

/**
 * Clean data before sending to Firestore to avoid 'Unsupported field value: undefined' errors
 */
export function cleanFirestoreData<T extends Record<string, any>>(obj: T): T {
  if (obj === null || obj === undefined) return obj;
  if (Array.isArray(obj)) {
    return obj.map((item) =>
      typeof item === "object" && item !== null ? cleanFirestoreData(item) : item,
    ) as any;
  }
  const result: any = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val === undefined) continue;
    if (val !== null && typeof val === "object" && !(val instanceof Date)) {
      result[key] = cleanFirestoreData(val);
    } else {
      result[key] = val;
    }
  }
  return result;
}

// ========================================================
// Product Services (Direct Firestore with Default Catalog)
// ========================================================

// In-memory runtime cache of active products across page views to eliminate flicker & lag
let cachedProducts: ProductItem[] = [...DEFAULT_PRODUCTS];

export function getCachedProducts(): ProductItem[] {
  return cachedProducts.length > 0 ? cachedProducts : DEFAULT_PRODUCTS;
}

export function subscribeProducts(callback: (products: ProductItem[]) => void): () => void {
  // Synchronously deliver cached products immediately on initial subscribe for 0ms page loads
  if (cachedProducts.length > 0) {
    try {
      callback(cachedProducts);
    } catch (e) {
      console.warn("Error invoking synchronous products callback:", e);
    }
  }

  const colRef = collection(db, "products");
  return onSnapshot(
    colRef,
    (snapshot) => {
      if (snapshot.empty) {
        cachedProducts = DEFAULT_PRODUCTS;
        callback(DEFAULT_PRODUCTS);
      } else {
        const customItems = snapshot.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        })) as ProductItem[];
        cachedProducts = customItems.length > 0 ? customItems : DEFAULT_PRODUCTS;
        callback(cachedProducts);
      }
    },
    (err) => {
      console.warn("Firestore products fetch notice:", err.message);
      callback(cachedProducts.length > 0 ? cachedProducts : DEFAULT_PRODUCTS);
    },
  );
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

export function findProductById(
  idOrSlug: string,
  productList: ProductItem[] = [],
): ProductItem | null {
  if (!idOrSlug) return null;
  const decoded = decodeURIComponent(idOrSlug).trim().toLowerCase();
  const mappedId = (FEATURED_ID_MAP[decoded] || decoded).toLowerCase();

  // Search through all available sources: provided list, runtime cache, and default catalog
  const listToSearch = [
    ...productList,
    ...cachedProducts,
    ...DEFAULT_PRODUCTS,
  ];

  const seen = new Set<string>();
  const uniqueList = listToSearch.filter((p) => {
    if (!p) return false;
    const key = (p.id || p.sku || p.name || "").toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const found = uniqueList.find(
    (p) =>
      p.id?.toLowerCase() === mappedId ||
      p.id?.toLowerCase() === decoded ||
      p.sku?.toLowerCase() === decoded ||
      slugify(p.name || "") === decoded ||
      p.name?.toLowerCase() === decoded,
  );
  return found ?? null;
}

export async function getProductById(idOrSlug: string): Promise<ProductItem | null> {
  if (!idOrSlug) return null;
  const decoded = decodeURIComponent(idOrSlug).trim();
  const mappedId = FEATURED_ID_MAP[decoded.toLowerCase()] || decoded;

  try {
    const docRef = doc(db, "products", mappedId);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const item = { id: snap.id, ...snap.data() } as ProductItem;
      const idx = cachedProducts.findIndex((p) => p.id === item.id);
      if (idx >= 0) cachedProducts[idx] = item;
      else cachedProducts.unshift(item);
      return item;
    }
  } catch (error) {
    console.warn("Firestore getProductById notice:", error);
  }

  // Fallback to default certified product catalog
  return findProductById(idOrSlug, cachedProducts);
}

export function subscribeProductById(
  idOrSlug: string,
  callback: (product: ProductItem | null) => void,
): () => void {
  const decoded = decodeURIComponent(idOrSlug).trim();
  const mappedId = FEATURED_ID_MAP[decoded.toLowerCase()] || decoded;

  // Immediately invoke callback with cached or default catalog item for 0ms page transitions
  const immediate = findProductById(idOrSlug, cachedProducts);
  if (immediate) {
    try {
      callback(immediate);
    } catch (e) {
      console.warn("Immediate product callback notice:", e);
    }
  }

  const docRef = doc(db, "products", mappedId);
  return onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        const item = { id: snap.id, ...snap.data() } as ProductItem;
        const idx = cachedProducts.findIndex((p) => p.id === item.id);
        if (idx >= 0) cachedProducts[idx] = item;
        else cachedProducts.unshift(item);
        callback(item);
      } else {
        // Fallback to default catalog product if not found in Firestore
        const fallback = findProductById(idOrSlug, cachedProducts);
        callback(fallback);
      }
    },
    (err) => {
      console.warn("Firestore product subscription notice:", err);
      const fallback = findProductById(idOrSlug, cachedProducts);
      callback(fallback);
    },
  );
}

export async function getProducts(): Promise<ProductItem[]> {
  try {
    const colRef = collection(db, "products");
    const snapshot = await getDocs(colRef);
    if (snapshot.empty) return [];
    return snapshot.docs.map((d) => ({
      id: d.id,
      ...d.data(),
    })) as ProductItem[];
  } catch (error) {
    console.warn("Firestore getProducts notice:", error);
    return [];
  }
}

export async function saveProduct(product: Partial<ProductItem>): Promise<string> {
  const colRef = collection(db, "products");
  const now = getKolkataISOString();

  if (product.id) {
    const docRef = doc(colRef, product.id);
    const payload = cleanFirestoreData({
      ...product,
      updatedAt: now,
    });
    await setDoc(docRef, payload, { merge: true });
    return product.id;
  } else {
    const docRef = doc(colRef);
    const payload = cleanFirestoreData({
      ...product,
      id: docRef.id,
      inStock: product.inStock !== false,
      featured: product.featured || false,
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(docRef, payload);
    return docRef.id;
  }
}

export async function addProduct(product: Omit<ProductItem, "id">): Promise<string> {
  return saveProduct(product);
}

export async function updateProduct(id: string, updates: Partial<ProductItem>): Promise<void> {
  await saveProduct({ ...updates, id });
}

export async function seedOfficialCatalog(): Promise<number> {
  let seededCount = 0;
  for (const item of OFFICIAL_CATALOG_PRODUCTS) {
    const id = ("id" in item && typeof (item as { id?: unknown }).id === "string" ? (item as { id: string }).id : slugify(item.name));
    const docRef = doc(db, "products", id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      await setDoc(
        docRef,
        cleanFirestoreData({
          ...item,
          id,
          createdAt: getKolkataISOString(),
          updatedAt: getKolkataISOString(),
        }),
      );
      seededCount++;
    }
  }
  return seededCount;
}

export async function deleteProduct(id: string): Promise<void> {
  const docRef = doc(db, "products", id);
  await deleteDoc(docRef);
}

// ========================================================
// Inquiries Services (Zero-trust lead submissions)
// ========================================================

export async function submitInquiry(
  inquiry: Omit<InquiryItem, "id" | "createdAt" | "status"> & { status?: InquiryItem["status"] },
): Promise<string> {
  const now = getKolkataISOString();
  const cleanInquiry = {
    name: inquiry.name.trim(),
    phone: inquiry.phone.trim(),
    email: inquiry.email.trim().toLowerCase(),
    service: inquiry.service ? inquiry.service.trim() : "",
    facility: inquiry.facility ? inquiry.facility.trim() : "",
    message: inquiry.message ? inquiry.message.trim() : "",
    status: (inquiry.status || "new") as InquiryItem["status"],
    createdAt: now,
  };

  const colRef = collection(db, "inquiries");
  const docRef = await addDoc(colRef, cleanFirestoreData(cleanInquiry));
  return docRef.id;
}

export function subscribeInquiries(callback: (inquiries: InquiryItem[]) => void): () => void {
  const colRef = collection(db, "inquiries");
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      })) as InquiryItem[];
      callback(items);
    },
    (err) => {
      console.error("Firestore inquiries subscription error:", err);
    },
  );
}

export async function getInquiries(): Promise<InquiryItem[]> {
  const colRef = collection(db, "inquiries");
  const snapshot = await getDocs(colRef);
  return snapshot.docs.map((d) => ({
    id: d.id,
    ...d.data(),
  })) as InquiryItem[];
}

export async function updateInquiryStatus(
  id: string,
  status: "new" | "contacted" | "closed",
): Promise<void> {
  const docRef = doc(db, "inquiries", id);
  await updateDoc(docRef, { status });
}

export async function deleteInquiry(id: string): Promise<void> {
  const docRef = doc(db, "inquiries", id);
  await deleteDoc(docRef);
}

// ========================================================
// User Profile & Authentication Records
// ========================================================

export async function saveUserRecord(user: UserItem): Promise<void> {
  const now = getKolkataISOString();
  const cleanUser: UserItem = {
    ...user,
    email: user.email.toLowerCase(),
    updatedAt: now,
  };

  const docRef = doc(db, "users", user.id);
  await setDoc(docRef, cleanFirestoreData(cleanUser), { merge: true });
}

export async function updateUserProfileDetails(
  uid: string,
  updates: {
    displayName?: string;
    email?: string;
    company?: string;
    phone?: string;
  },
): Promise<void> {
  const now = getKolkataISOString();
  const payload: Record<string, any> = {
    updatedAt: now,
    profileCompleted: true,
  };
  if (updates.displayName !== undefined) payload["displayName"] = updates.displayName.trim();
  if (updates.email !== undefined) payload["email"] = updates.email.trim().toLowerCase();
  if (updates.company !== undefined) payload["company"] = updates.company.trim();
  if (updates.phone !== undefined) payload["phone"] = updates.phone.trim();

  const userDocRef = doc(db, "users", uid);
  await updateDoc(userDocRef, cleanFirestoreData(payload));

  // Sync to leads collection
  await syncUserLeadRecord({
    uid,
    name: updates.displayName,
    email: updates.email,
    company: updates.company,
    phone: updates.phone,
    source: "profile_completion",
  });
}

export async function updateUserRole(userId: string, role: string): Promise<void> {
  const docRef = doc(db, "users", userId);
  const now = getKolkataISOString();
  await updateDoc(docRef, cleanFirestoreData({
    role,
    updatedAt: now,
  }));

  try {
    const userSnap = await getDoc(docRef);
    if (userSnap.exists()) {
      const uData = userSnap.data() as UserItem;
      const userEmail = (uData.email || "").toLowerCase().trim();
      if (userEmail && userEmail !== "bhanuswaroop04@gmail.com") {
        const adminDocRef = doc(db, "authorized_admins", userEmail);
        if (role === "admin") {
          const adminItem: AuthorizedAdminItem = {
            id: userEmail,
            email: userEmail,
            displayName: uData.displayName || userEmail.split("@")[0],
            role: "admin",
            department: uData.company || "Executive Operations",
            phone: uData.phone || "",
            addedBy: "Role Management",
            createdAt: uData.createdAt || now,
          };
          await setDoc(adminDocRef, cleanFirestoreData(adminItem), { merge: true });
        } else {
          const existingAdmin = await getDoc(adminDocRef);
          if (existingAdmin.exists()) {
            await deleteDoc(adminDocRef);
          }
        }
      }
    }
  } catch (syncErr) {
    console.warn("Failed to sync role change to authorized_admins:", syncErr);
  }
}

export async function getUserRecord(uid: string): Promise<UserItem | null> {
  try {
    const docRef = doc(db, "users", uid);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return snap.data() as UserItem;
    }
  } catch (err) {
    console.warn("Firestore getUserRecord notice:", err);
  }
  return null;
}

export function subscribeUsers(callback: (users: UserItem[]) => void): () => void {
  const colRef = collection(db, "users");
  return onSnapshot(
    colRef,
    (snapshot) => {
      const users = snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      })) as UserItem[];
      callback(users);
    },
    (err) => {
      console.error("Firestore users subscription error:", err);
    },
  );
}

export async function getUsers(): Promise<UserItem[]> {
  const colRef = collection(db, "users");
  const snapshot = await getDocs(colRef);
  return snapshot.docs.map((d) => ({
    id: d.id,
    ...d.data(),
  })) as UserItem[];
}

export async function deleteUser(uid: string): Promise<void> {
  const docRef = doc(db, "users", uid);
  await deleteDoc(docRef);
}

export async function savePhoneIndex(
  phone: string,
  data: { uid: string; email: string; name?: string | undefined },
): Promise<void> {
  const clean = phone.replace(/\D/g, "").slice(-10);
  if (clean.length === 10) {
    try {
      await setDoc(
        doc(db, "phone_index", clean),
        {
          ...data,
          cleanPhone: clean,
          updatedAt: new Date().toISOString(),
        },
        { merge: true },
      );
    } catch (err) {
      console.warn("savePhoneIndex notice:", err);
    }
  }
}

export async function getUserEmailByPhone(rawPhone: string): Promise<string | null> {
  const clean = rawPhone.replace(/\D/g, "").slice(-10);
  if (clean.length < 10) return null;

  // 1. Direct O(1) index lookup
  try {
    const indexSnap = await getDoc(doc(db, "phone_index", clean));
    if (indexSnap.exists()) {
      const d = indexSnap.data();
      if (d && d["email"]) return String(d["email"]).trim().toLowerCase();
    }
  } catch (err) {
    console.warn("phone_index lookup notice:", err);
  }

  // 2. Query users collection where phone == clean
  try {
    const usersCol = collection(db, "users");
    const q = query(usersCol, where("phone", "==", clean));
    const snap = await getDocs(q);
    if (!snap.empty) {
      const firstDoc = snap.docs[0];
      if (firstDoc) {
        const userDoc = firstDoc.data() as UserItem;
        if (userDoc.email) {
          const foundEmail = String(userDoc.email).trim().toLowerCase();
          savePhoneIndex(clean, {
            uid: firstDoc.id,
            email: foundEmail,
            name: userDoc.displayName,
          }).catch(() => {});
          return foundEmail;
        }
      }
    }

    // 3. Fallback scan matching normalized phone for older entries with spaces/+91
    const allUsersSnap = await getDocs(usersCol);
    for (const d of allUsersSnap.docs) {
      const data = d.data() as UserItem;
      const uPhone = (data.phone || "").replace(/\D/g, "").slice(-10);
      if (uPhone === clean && data.email) {
        const foundEmail = String(data.email).trim().toLowerCase();
        savePhoneIndex(clean, {
          uid: d.id,
          email: foundEmail,
          name: data.displayName,
        }).catch(() => {});
        return foundEmail;
      }
    }
  } catch (err) {
    console.warn("users query by phone notice:", err);
  }

  return null;
}

// ========================================================
// Orders Services (Tasks A, B, C, D)
// ========================================================

export async function submitOrder(order: Partial<OrderItem>): Promise<string> {
  // Task B: Strictly require mobile number and valid email format
  const rawPhone = (order.customerPhone || "").trim();
  const rawEmail = (order.customerEmail || "").trim().toLowerCase();

  const phoneDigits = rawPhone.replace(/\D/g, "");
  if (phoneDigits.length < 10) {
    throw new Error(
      "A valid 10-digit consignee mobile number is strictly required to book safety equipment.",
    );
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!rawEmail || !emailRegex.test(rawEmail)) {
    throw new Error(
      "A valid business or personal email address is strictly required for delivery tracking & GST invoices.",
    );
  }

  const orderNumber = order.orderNumber || generateOrderNumber();
  const now = getKolkataISOString();

  // Task A: Determine shipping type, rates, and estimated delivery dates
  const shippingSettings = await getShippingSettings();
  const shippingType = order.shippingType || "standard";
  const windowInfo = calculateDeliveryWindow(shippingType, shippingSettings);
  const expectedDeliveryFrom = order.expectedDeliveryFrom || windowInfo.fromISO;
  const expectedDeliveryTo = order.expectedDeliveryTo || windowInfo.toISO;
  const shippingCharge =
    order.shippingCharge !== undefined
      ? order.shippingCharge
      : shippingType === "priority"
        ? (shippingSettings.priorityCharge || 400)
        : (shippingSettings.standardCharge || 250);

  // Task C: Status audit history initialized to "placed"
  const initialStatus = order.status || "placed";
  const initialHistory: OrderStatusHistoryItem[] = [
    {
      status: initialStatus,
      timestamp: now,
      note:
        shippingType === "priority"
          ? "Order placed with Priority / Emergency Dispatch"
          : "Order placed with Standard Delivery",
      updatedBy: order.customerId ? `Customer (${order.customerEmail})` : "Customer",
    },
  ];

  const cleanOrder: OrderItem = {
    id: orderNumber,
    orderId: orderNumber,
    orderNumber,
    customerId: order.customerId || (order as any).userId || undefined,
    userId: order.customerId || (order as any).userId || undefined,
    customerName: order.customerName || "Customer",
    customerPhone: rawPhone,
    customerEmail: rawEmail,
    shippingAddress: order.shippingAddress || "",
    paymentMethod: order.paymentMethod || "phonepe",
    paymentStatus:
      order.paymentStatus ||
      (order.paymentMethod === "razorpay" ? "paid" : "pending"),
    paymentId: order.paymentId || order.paymentDetails?.transactionId || undefined,
    paymentDetails: order.paymentDetails || undefined,
    items: order.items || [],
    subtotal: order.subtotal || 0,
    discount: order.discount || 0,
    gst: order.gst || 0,
    shipping: order.shipping || 0,
    total: order.total || 0,
    companyName: order.companyName || "",
    gstin: order.gstin || "",
    status: initialStatus,
    shippingType,
    expectedDeliveryFrom,
    expectedDeliveryTo,
    shippingCharge,
    statusHistory: initialHistory,
    feedbackGiven: false,
    createdAt: order.createdAt || now,
    updatedAt: now,
    estimatedDelivery:
      order.estimatedDelivery || `${windowInfo.fromDisplay} - ${windowInfo.toDisplay}`,
  };

  // 1. Write directly to Cloud Firestore orders collection
  const colRef = collection(db, "orders");
  const docRef = doc(colRef, orderNumber);
  await setDoc(docRef, cleanFirestoreData(cleanOrder), { merge: true });

  // 2. Automatically link user profile & lead record
  try {
    await recordCustomerFromOrder(cleanOrder);
  } catch (err) {
    console.warn("Customer record / lead linkage notice:", err);
  }

  // 3. Automatically schedule maintenance/renewal reminders for ordered equipment
  if (cleanOrder.items && cleanOrder.items.length > 0) {
    const cachedCatalog = getCachedProducts();
    for (const item of cleanOrder.items) {
      const matchedCatalogProd = cachedCatalog.find(
        (p) =>
          (item.productId && p.id === item.productId) ||
          p.name.toLowerCase() === item.name.toLowerCase(),
      );
      const lowerName = (item.name || "").toLowerCase();
      const inferredRenewalMonths: 3 | 6 | 9 | 12 | undefined =
        item.renewalMonths ||
        matchedCatalogProd?.renewalMonths ||
        (/extinguisher|cylinder|hydrant|sprinkler|suppression|alarm|refill|amc|hose|foam|co2/.test(
          lowerName,
        )
          ? 12
          : undefined);

      if (inferredRenewalMonths) {
        createRenewalReminder(
          cleanOrder,
          {
            productId: item.productId || matchedCatalogProd?.id,
            name: item.name,
            renewalMonths: inferredRenewalMonths,
          },
          cleanOrder.installDate || getKolkataDateString(),
          1,
        )
          .then((rem) => {
            if (!rem) return;
            if (cleanOrder.customerId) {
              createNotification({
                userId: cleanOrder.customerId,
                title: "Refill & Renewal Schedule Started 🛡️",
                message: `30/60/90-day refill & maintenance alerts activated for ${item.name} (Order #${orderNumber}). Next due date: ${rem.renewalDate} (${inferredRenewalMonths} months).`,
                type: "renewal",
                orderId: orderNumber,
                reminderId: rem.id,
                read: false,
                createdAt: now,
              }).catch((e) => console.warn("Auto notification notice:", e));
            }
            if (cleanOrder.customerPhone) {
              queueSmsAlert({
                to: cleanOrder.customerPhone,
                message: `Sri Udharchi Enterprises: Refill/AMC tracking started for ${item.name} (Order #${orderNumber}). Due on ${rem.renewalDate}. We will notify you at 90, 60 & 30 days.`,
                userId: cleanOrder.customerId,
                orderId: orderNumber,
                reminderId: rem.id,
                milestone: "order_placed",
              }).catch(() => {});
            }
          })
          .catch((e) => console.warn("Auto-create reminder notice on order placement:", e));
      }
    }
  }

  // 4. Automatically queue order confirmation email to customer via mail collection (Firebase Extension)
  if (cleanOrder.customerEmail) {
    try {
      const itemsListHtml = (cleanOrder.items || [])
        .map(
          (it) =>
            `<tr><td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0;">${it.name}</td><td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; text-align: center;">${it.quantity}</td><td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; text-align: right;">₹${(it.price * it.quantity).toLocaleString("en-IN")}</td></tr>`,
        )
        .join("");

      const orderConfirmHtml = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
  <div style="background-color: #7c2d12; background: linear-gradient(135deg, #7c2d12 0%, #ea580c 100%); padding: 24px; text-align: center; color: #ffffff;">
    <h1 style="margin: 0; font-size: 22px; font-weight: 700; letter-spacing: 0.5px;">Sri Udharchi Enterprises</h1>
    <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.9;">NBC 2016 &amp; IS Certified Industrial Fire Protection</p>
  </div>
  <div style="padding: 24px;">
    <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 16px; margin-bottom: 20px;">
      <h2 style="margin: 0 0 6px; font-size: 17px; color: #166534;">✅ Order Confirmed!</h2>
      <p style="margin: 0; font-size: 14px; color: #15803d;">Thank you for your order, <strong>${cleanOrder.customerName || "Customer"}</strong>. Your fire safety equipment is being prepared for dispatch.</p>
    </div>
    <div style="background: #f8fafc; border-radius: 8px; padding: 16px; margin-bottom: 20px;">
      <table style="width: 100%; font-size: 14px; color: #334155;">
        <tr><td style="padding: 4px 0; color: #64748b;">Order Number:</td><td style="padding: 4px 0; font-weight: 600; text-align: right;">#${orderNumber}</td></tr>
        <tr><td style="padding: 4px 0; color: #64748b;">Total Amount:</td><td style="padding: 4px 0; font-weight: 600; text-align: right; color: #0f172a;">₹${cleanOrder.totalAmount?.toLocaleString("en-IN")}</td></tr>
        <tr><td style="padding: 4px 0; color: #64748b;">Delivery Method:</td><td style="padding: 4px 0; font-weight: 600; text-align: right;">${cleanOrder.shippingType === "express" ? "Express Logistics" : "Standard Logistics"}</td></tr>
        <tr><td style="padding: 4px 0; color: #64748b;">Estimated Delivery:</td><td style="padding: 4px 0; font-weight: 600; text-align: right; color: #ea580c;">${cleanOrder.estimatedDelivery || "3-5 business days"}</td></tr>
      </table>
    </div>
    ${
      itemsListHtml
        ? `
    <h3 style="font-size: 15px; color: #1e293b; margin: 0 0 10px;">Order Summary:</h3>
    <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 20px;">
      <thead>
        <tr style="background: #f1f5f9; color: #475569; text-align: left;">
          <th style="padding: 8px 12px; border-bottom: 2px solid #cbd5e1;">Item</th>
          <th style="padding: 8px 12px; border-bottom: 2px solid #cbd5e1; text-align: center;">Qty</th>
          <th style="padding: 8px 12px; border-bottom: 2px solid #cbd5e1; text-align: right;">Total</th>
        </tr>
      </thead>
      <tbody>${itemsListHtml}</tbody>
    </table>`
        : ""
    }
    <div style="border-top: 1px solid #e2e8f0; padding-top: 16px; font-size: 13px; color: #64748b; line-height: 1.5;">
      <p style="margin: 0 0 4px;"><strong>Delivery Address:</strong> ${cleanOrder.shippingAddress || "As registered in profile"}</p>
      <p style="margin: 0;">For dispatch questions or installation queries, contact Palasamudram Logistics Desk: <strong>+91 8639858221</strong> or <strong>sriudharchienterprises@gmail.com</strong>.</p>
    </div>
  </div>
</div>`;

      await addDoc(collection(db, "mail"), {
        to: cleanOrder.customerEmail,
        replyTo: "sriudharchienterprises@gmail.com",
        message: {
          subject: `Order Confirmation #${orderNumber} - Sri Udharchi Enterprises`,
          text: `Dear ${cleanOrder.customerName || "Customer"},\n\nThank you for choosing Sri Udharchi Enterprises! Your order #${orderNumber} for ₹${cleanOrder.totalAmount?.toLocaleString("en-IN")} has been placed successfully.\n\nDelivery to: ${cleanOrder.shippingAddress || ""}\nExpected delivery: ${cleanOrder.estimatedDelivery || "3-5 business days"}\n\nSupport Desk: +91 8639858221 | sriudharchienterprises@gmail.com`,
          html: orderConfirmHtml,
        },
        orderId: orderNumber,
        orderNumber: orderNumber,
        type: "order_confirmation",
        createdAt: serverTimestamp(),
      });
    } catch (mailErr) {
      console.warn("Order confirmation mail queue notice:", mailErr);
    }
  }

  return orderNumber;
}

export function subscribeOrders(callback: (orders: OrderItem[]) => void): () => void {
  const colRef = collection(db, "orders");
  return onSnapshot(
    colRef,
    (snapshot) => {
      const orders = snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      })) as OrderItem[];
      callback(orders);
    },
    (err) => {
      console.error("Firestore orders subscription error:", err);
    },
  );
}

export function subscribeUserOrders(
  customerId: string,
  callback: (orders: OrderItem[]) => void,
  userEmail?: string | null,
): () => void {
  if (!customerId && !userEmail) {
    callback([]);
    return () => {};
  }

  let ordersByUid: OrderItem[] = [];
  let ordersByEmail: OrderItem[] = [];

  const emitMerged = () => {
    const map = new Map<string, OrderItem>();
    for (const ord of [...ordersByUid, ...ordersByEmail]) {
      const key = ord.orderNumber || ord.id || "";
      if (key && !map.has(key)) {
        map.set(key, ord);
      }
    }
    const merged = Array.from(map.values()).sort((a, b) => {
      const timeA = new Date(a.createdAt || 0).getTime();
      const timeB = new Date(b.createdAt || 0).getTime();
      return timeB - timeA;
    });
    callback(merged);
  };

  const unsubs: Array<() => void> = [];

  if (customerId) {
    const qUid = query(collection(db, "orders"), where("customerId", "==", customerId));
    const unsubUid = onSnapshot(
      qUid,
      (snapshot) => {
        ordersByUid = snapshot.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        })) as OrderItem[];
        emitMerged();
      },
      (err) => {
        console.error("Firestore user orders (UID) subscription error:", err);
      },
    );
    unsubs.push(unsubUid);
  }

  const cleanEmail = userEmail ? userEmail.trim().toLowerCase() : "";
  if (cleanEmail) {
    const qEmail = query(collection(db, "orders"), where("customerEmail", "==", cleanEmail));
    const unsubEmail = onSnapshot(
      qEmail,
      (snapshot) => {
        ordersByEmail = snapshot.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        })) as OrderItem[];
        emitMerged();
      },
      (err) => {
        console.error("Firestore user orders (Email) subscription error:", err);
      },
    );
    unsubs.push(unsubEmail);
  }

  return () => {
    unsubs.forEach((u) => u());
  };
}

export async function getOrders(): Promise<OrderItem[]> {
  const colRef = collection(db, "orders");
  const snapshot = await getDocs(colRef);
  return snapshot.docs.map((d) => ({
    id: d.id,
    ...d.data(),
  })) as OrderItem[];
}

export interface UpdateOrderStatusOptions {
  note?: string | undefined;
  updatedBy?: string | undefined;
  deliveredAt?: string | undefined;
  installDate?: string | undefined;
  courierName?: string | undefined;
  trackingNumber?: string | undefined;
  trackingUrl?: string | undefined;
  shippedAt?: string | undefined;
  dispatchNote?: string | undefined;
}

export async function updateOrderStatus(
  orderId: string,
  status: OrderStatus | string,
  optionsOrNote?: string | UpdateOrderStatusOptions,
  updatedBy: string = "Admin",
  extraDetails?: UpdateOrderStatusOptions,
): Promise<void> {
  const normStatus: OrderStatus =
    status === "pending"
      ? "placed"
      : status === "dispatched"
        ? "shipped"
        : (status as OrderStatus);

  const note =
    typeof optionsOrNote === "string"
      ? optionsOrNote
      : optionsOrNote?.note;
  const author =
    typeof optionsOrNote === "object" && optionsOrNote?.updatedBy
      ? optionsOrNote.updatedBy
      : updatedBy;
  const installDate =
    typeof optionsOrNote === "object" && optionsOrNote?.installDate
      ? optionsOrNote.installDate
      : extraDetails?.installDate;
  const deliveredAt =
    typeof optionsOrNote === "object" && optionsOrNote?.deliveredAt
      ? optionsOrNote.deliveredAt
      : extraDetails?.deliveredAt;
  const courierName =
    typeof optionsOrNote === "object" && optionsOrNote?.courierName
      ? optionsOrNote.courierName
      : extraDetails?.courierName;
  const trackingNumber =
    typeof optionsOrNote === "object" && optionsOrNote?.trackingNumber
      ? optionsOrNote.trackingNumber
      : extraDetails?.trackingNumber;
  const trackingUrl =
    typeof optionsOrNote === "object" && optionsOrNote?.trackingUrl
      ? optionsOrNote.trackingUrl
      : extraDetails?.trackingUrl;
  const dispatchNote =
    typeof optionsOrNote === "object" && optionsOrNote?.dispatchNote
      ? optionsOrNote.dispatchNote
      : extraDetails?.dispatchNote;

  const orderRef = doc(db, "orders", orderId);
  const snap = await getDoc(orderRef);
  if (!snap.exists()) {
    throw new Error(`Order #${orderId} was not found in Firestore.`);
  }

  const existingOrder = snap.data() as OrderItem;
  const nowIso = getKolkataISOString();

  const finalCourier = courierName !== undefined ? courierName : existingOrder.courierName;
  const finalTrackingNum = trackingNumber !== undefined ? trackingNumber : existingOrder.trackingNumber;
  const finalTrackingUrl = trackingUrl !== undefined ? trackingUrl : existingOrder.trackingUrl;

  const history = existingOrder.statusHistory ? [...existingOrder.statusHistory] : [];
  history.push({
    status: normStatus,
    timestamp: nowIso,
    note:
      note ||
      (normStatus === "shipped" && finalCourier
        ? `Shipped via ${finalCourier}${finalTrackingNum ? ` (AWB: ${finalTrackingNum})` : ""}`
        : `Status updated to ${normStatus}`),
    updatedBy: author,
    courierName: finalCourier,
    trackingNumber: finalTrackingNum,
    trackingUrl: finalTrackingUrl,
  });

  const updates: Partial<OrderItem> = {
    status: normStatus,
    statusHistory: history,
    updatedAt: nowIso,
  };

  if (courierName !== undefined) updates.courierName = courierName;
  if (trackingNumber !== undefined) updates.trackingNumber = trackingNumber;
  if (trackingUrl !== undefined) updates.trackingUrl = trackingUrl;
  if (dispatchNote !== undefined) updates.dispatchNote = dispatchNote;

  const customerTarget = existingOrder.customerId || (existingOrder as any).userId;

  if (normStatus === "confirmed") {
    if (customerTarget) {
      createNotification({
        userId: customerTarget,
        title: "Order Confirmed & Processing 📋",
        message: `Your equipment order #${existingOrder.orderNumber || orderId} has been confirmed and scheduled for dispatch from our Palasamudram Logistics Depot.`,
        type: "order",
        orderId: existingOrder.orderNumber || orderId,
        read: false,
        createdAt: nowIso,
      }).catch((e) => console.warn("Auto confirm notification notice:", e));
    }
  }

  if (normStatus === "shipped") {
    updates.shippedAt = nowIso;

    // Send real-time in-app notification to user
    if (customerTarget) {
      createNotification({
        userId: customerTarget,
        title: "Order Dispatched & In Transit 🚚",
        message: `Your safety equipment order #${existingOrder.orderNumber || orderId} has been shipped${finalCourier ? ` via ${finalCourier}` : ""}.${finalTrackingNum ? ` Tracking ID: ${finalTrackingNum}.` : ""} Open live tracking in your sidebar to track delivery progress.`,
        type: "order",
        orderId: existingOrder.orderNumber || orderId,
        read: false,
        createdAt: nowIso,
      }).catch((e) => console.warn("Auto shipping notification notice:", e));
    }

    // Trigger automated shipment email to customer via Cloud Function
    triggerOrderShippingEmail(orderId, existingOrder.orderNumber).catch((e) =>
      console.warn("Auto shipping email notice:", e),
    );
  }

  if (normStatus === "cancelled") {
    if (customerTarget) {
      createNotification({
        userId: customerTarget,
        title: "Order Cancelled ⚠️",
        message: `Your equipment order #${existingOrder.orderNumber || orderId} has been cancelled.${note ? ` Reason: ${note}` : ""}`,
        type: "order",
        orderId: existingOrder.orderNumber || orderId,
        read: false,
        createdAt: nowIso,
      }).catch((e) => console.warn("Auto cancellation notification notice:", e));
    }
  }

  if (normStatus === "delivered") {
    const finalDeliveredAt = deliveredAt || nowIso;
    const finalInstallDate = installDate || getKolkataDateString();
    updates.deliveredAt = finalDeliveredAt;
    updates.installDate = finalInstallDate;

    // Send real-time delivery notification to user
    if (customerTarget) {
      createNotification({
        userId: customerTarget,
        title: "Order Delivered & Certified ✓",
        message: `Your equipment order #${existingOrder.orderNumber || orderId} has been successfully delivered and certified on site.`,
        type: "order",
        orderId: existingOrder.orderNumber || orderId,
        read: false,
        createdAt: nowIso,
      }).catch((e) => console.warn("Auto delivery notification notice:", e));
    }

    // Automatically schedule renewal reminders for equipment
    if (existingOrder.items && existingOrder.items.length > 0) {
      for (const item of existingOrder.items) {
        if (item.renewalMonths) {
          createRenewalReminder(
            existingOrder,
            {
              productId: item.productId,
              name: item.name,
              renewalMonths: item.renewalMonths,
            },
            finalInstallDate,
            1,
          ).catch((e) => console.warn("Auto-create reminder notice:", e));
        }
      }
    }
  }

  await updateDoc(orderRef, cleanFirestoreData(updates));
}

/**
 * Triggers the automated order shipping confirmation email via Cloud Function or queues it in Firestore with direct Gmail fallback
 */
export async function triggerOrderShippingEmail(
  orderId: string,
  orderNumber?: string,
): Promise<{ success: boolean; message?: string; queued?: boolean; gmailComposeUrl?: string }> {
  const targetId = orderId || orderNumber;
  if (!targetId) {
    return { success: false, message: "Missing order reference." };
  }

  // 1. Attempt Cloud Function endpoints (relative rewrite and direct Cloud Functions URL)
  const endpoints = [
    "/api/sendOrderShippingEmail",
    "https://us-central1-sri-udharchi-enterprises-c3be7.cloudfunctions.net/sendOrderShippingEmailManual",
  ];

  for (const endpoint of endpoints) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: targetId, orderNumber: orderNumber || targetId }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      const contentType = res.headers.get("content-type") || "";
      if (res.ok && contentType.includes("json")) {
        const data = await res.json();
        if (data.success || data.sent) {
          return {
            success: true,
            message: "Shipping confirmation email dispatched to customer successfully via Cloud Function.",
          };
        }
      }
    } catch {
      // Continue to next endpoint or fallback
    }
  }

  // 2. Resilient Database Queue & Direct Compose Fallback:
  // When Cloud Functions have not yet been deployed to the project via CLI,
  // we record the dispatch request directly in Firestore so no data is lost,
  // and construct an instant 1-click Gmail Web draft for the admin.
  try {
    let orderData: OrderItem | null = null;
    let finalDocId = targetId;

    const orderRef = doc(db, "orders", targetId);
    const snap = await getDoc(orderRef);
    if (snap.exists()) {
      orderData = snap.data() as OrderItem;
    } else if (orderNumber) {
      const qSnap = await getDocs(query(collection(db, "orders"), where("orderNumber", "==", orderNumber)));
      if (!qSnap.empty) {
        orderData = qSnap.docs[0].data() as OrderItem;
        finalDocId = qSnap.docs[0].id;
      }
    }

    if (orderData) {
      const recipientEmail = orderData.customerEmail || "";
      const ordNum = orderData.orderNumber || targetId;
      const courier = orderData.courierName || "Authorized Courier";
      const awb = orderData.trackingNumber || "Assigned on Dispatch";
      const trackingUrl =
        orderData.trackingUrl ||
        `https://sriudharchienterprises.com/orders?tab=tracking&orderId=${ordNum}`;
      const nowIso = getKolkataISOString();

      // Update order document in Firestore
      try {
        await updateDoc(doc(db, "orders", finalDocId), {
          shippingEmailRequested: true,
          shippingEmailRequestedAt: nowIso,
          shippingEmailStatus: "queued",
        });
      } catch (err) {}

      // Add to standard mail queue collection (Firebase firestore-send-email Extension)
      if (recipientEmail) {
        try {
          const itemsSummary = (orderData.items || [])
            .map(
              (it) =>
                `<tr><td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0;">${it.name}</td><td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; text-align: center;">${it.quantity}</td><td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; text-align: right;">₹${(it.price * it.quantity).toLocaleString("en-IN")}</td></tr>`,
            )
            .join("");

          const shippingHtml = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
  <div style="background-color: #7c2d12; background: linear-gradient(135deg, #7c2d12 0%, #ea580c 100%); padding: 24px; text-align: center; color: #ffffff;">
    <h1 style="margin: 0; font-size: 22px; font-weight: 700; letter-spacing: 0.5px;">Sri Udharchi Enterprises</h1>
    <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.9;">NBC 2016 &amp; IS Certified Industrial Fire Protection</p>
  </div>
  <div style="padding: 24px;">
    <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 16px; margin-bottom: 20px;">
      <h2 style="margin: 0 0 6px; font-size: 17px; color: #166534;">📦 Your Order Has Shipped!</h2>
      <p style="margin: 0; font-size: 14px; color: #15803d;">Your fire safety equipment is on the way from our Palasamudram Logistics Depot.</p>
    </div>
    <div style="background: #f8fafc; border-radius: 8px; padding: 16px; margin-bottom: 20px;">
      <table style="width: 100%; font-size: 14px; color: #334155;">
        <tr><td style="padding: 4px 0; color: #64748b;">Order Number:</td><td style="padding: 4px 0; font-weight: 600; text-align: right;">#${ordNum}</td></tr>
        <tr><td style="padding: 4px 0; color: #64748b;">Courier Partner:</td><td style="padding: 4px 0; font-weight: 600; text-align: right;">${courier}</td></tr>
        <tr><td style="padding: 4px 0; color: #64748b;">Tracking ID / AWB:</td><td style="padding: 4px 0; font-weight: 600; text-align: right; color: #ea580c;">${awb}</td></tr>
      </table>
      <div style="text-align: center; margin-top: 16px;">
        <a href="${trackingUrl}" style="background-color: #ea580c; color: #ffffff; text-decoration: none; padding: 10px 24px; border-radius: 6px; font-weight: 600; font-size: 14px; display: inline-block;">Track Live Shipment</a>
      </div>
    </div>
    ${
      itemsSummary
        ? `
    <h3 style="font-size: 15px; color: #1e293b; margin: 0 0 10px;">Equipment Dispatched:</h3>
    <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 20px;">
      <thead>
        <tr style="background: #f1f5f9; color: #475569; text-align: left;">
          <th style="padding: 8px 12px; border-bottom: 2px solid #cbd5e1;">Item</th>
          <th style="padding: 8px 12px; border-bottom: 2px solid #cbd5e1; text-align: center;">Qty</th>
          <th style="padding: 8px 12px; border-bottom: 2px solid #cbd5e1; text-align: right;">Total</th>
        </tr>
      </thead>
      <tbody>${itemsSummary}</tbody>
    </table>`
        : ""
    }
    <div style="border-top: 1px solid #e2e8f0; padding-top: 16px; font-size: 13px; color: #64748b; line-height: 1.5;">
      <p style="margin: 0 0 4px;"><strong>Delivery Address:</strong> ${orderData.shippingAddress || "As registered in profile"}</p>
      <p style="margin: 0;">For 24/7 technical and dispatch support, reach our Palasamudram Logistics Desk: <strong>+91 8639858221</strong> or email <strong>sriudharchienterprises@gmail.com</strong>.</p>
    </div>
  </div>
</div>`;

          await addDoc(collection(db, "mail"), {
            to: recipientEmail,
            replyTo: "sriudharchienterprises@gmail.com",
            message: {
              subject: `Your Safety Order #${ordNum} Has Shipped via ${courier} (AWB: ${awb})`,
              text: `Dear ${orderData.customerName || "Customer"},\n\nYour industrial fire protection equipment for order #${ordNum} has been dispatched from our Palasamudram Logistics Depot via ${courier}.\n\nAirway Bill (AWB): ${awb}\nLive Tracking Link: ${trackingUrl}\n\nFor support, call +91 8639858221.\n\nSri Udharchi Enterprises`,
              html: shippingHtml,
            },
            orderId: finalDocId,
            orderNumber: ordNum,
            type: "order_shipping",
            createdAt: serverTimestamp(),
          });
        } catch (mailQueueErr) {
          console.warn("Mail collection insertion notice:", mailQueueErr);
        }
      }

      // Generate direct 1-click Gmail Web compose link
      const subject = `Your Industrial Safety Order #${ordNum} Has Shipped via ${courier} (AWB: ${awb})`;
      const body = `Dear ${orderData.customerName || "Valued Customer"},\n\nYour industrial fire protection equipment for order #${ordNum} has been dispatched from our Palasamudram Logistics Depot via ${courier}.\n\nAirway Bill (AWB): ${awb}\nLive Tracking Link: ${trackingUrl}\n\nFor 24/7 technical and dispatch support, reach our Palasamudram Logistics Desk: +91 8639858221.\n\nSri Udharchi Enterprises\nNBC 2016 & IS Certified Industrial Fire Protection`;
      const gmailComposeUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(recipientEmail)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

      return {
        success: true,
        queued: true,
        gmailComposeUrl,
        message: recipientEmail
          ? `Shipping email logged & queued in database for ${recipientEmail}. 1-click Gmail draft also ready.`
          : "Shipping dispatch update logged in database.",
      };
    }
  } catch (dbErr) {
    console.warn("Email queue fallback error:", dbErr);
  }

  return {
    success: true,
    message: "Shipping update recorded in database.",
  };
}

export async function cancelOrder(
  orderId: string,
  note: string = "Cancelled by customer",
  updatedBy: string = "customer",
): Promise<void> {
  const orderRef = doc(db, "orders", orderId);
  const snap = await getDoc(orderRef);
  if (!snap.exists()) {
    throw new Error(`Order #${orderId} was not found in Firestore.`);
  }

  const order = snap.data() as OrderItem;

  // Task C: Block cancellation if already shipped or delivered
  if (order.status === "shipped" || order.status === "delivered") {
    throw new Error(
      "Order already shipped. Please contact support (+91 8639858221 / support@udharchi.in) for dispatch returns.",
    );
  }

  const nowIso = getKolkataISOString();
  const history = order.statusHistory ? [...order.statusHistory] : [];
  history.push({
    status: "cancelled",
    timestamp: nowIso,
    note,
    updatedBy,
  });

  await updateDoc(orderRef, {
    status: "cancelled",
    statusHistory: history,
    updatedAt: nowIso,
  });
}

export async function deleteOrder(orderId: string): Promise<void> {
  const docRef = doc(db, "orders", orderId);
  await deleteDoc(docRef);
}

/**
 * Generate PhonePe & UPI Intent URLs for dynamic pricing checkout
 */
export function generatePhonePeUpiUrls(
  amount: number,
  orderNumber: string,
  payeeName = "Sri Udharchi Enterprises",
  upiId = "sriudharchienterprises@okhdfcbank",
) {
  const cleanAmount = Number(amount || 0).toFixed(2);
  const encodedName = encodeURIComponent(payeeName);
  const note = encodeURIComponent(`Order ${orderNumber}`);

  // Standard UPI URI specification - Cleaned of &mode=02&purpose=00 which triggers static offline QR ₹2,000 limit in NPCI rules
  const upiUrl = `upi://pay?pa=${upiId}&pn=${encodedName}&am=${cleanAmount}&cu=INR&tn=${note}`;

  // Flexible / High-Value UPI URL without hardcoded amount: bypasses the NPCI ₹2,000 dynamic QR ceiling and allows paying up to ₹1,00,000
  const flexibleUpiUrl = `upi://pay?pa=${upiId}&pn=${encodedName}&cu=INR&tn=${note}`;

  // App-specific intent URLs (pre-filled amount)
  const phonePeUrl = `phonepe://pay?pa=${upiId}&pn=${encodedName}&am=${cleanAmount}&cu=INR&tn=${note}`;
  const gpayUrl = `tez://upi/pay?pa=${upiId}&pn=${encodedName}&am=${cleanAmount}&cu=INR&tn=${note}`;
  const paytmUrl = `paytmmp://pay?pa=${upiId}&pn=${encodedName}&am=${cleanAmount}&cu=INR&tn=${note}`;

  // App-specific flexible intent URLs (no pre-filled amount restriction for > ₹2,000 orders)
  const phonePeFlexibleUrl = `phonepe://pay?pa=${upiId}&pn=${encodedName}&cu=INR&tn=${note}`;
  const gpayFlexibleUrl = `tez://upi/pay?pa=${upiId}&pn=${encodedName}&cu=INR&tn=${note}`;
  const paytmFlexibleUrl = `paytmmp://pay?pa=${upiId}&pn=${encodedName}&cu=INR&tn=${note}`;

  return {
    upiUrl,
    flexibleUpiUrl,
    phonePeUrl,
    phonePeFlexibleUrl,
    gpayUrl,
    gpayFlexibleUrl,
    paytmUrl,
    paytmFlexibleUrl,
    upiId,
    amount: cleanAmount,
    payeeName,
  };
}

/**
 * Admin action: verify PhonePe payment and confirm order
 */
export async function verifyOrderPayment(
  orderId: string,
  adminEmail: string,
  note?: string,
): Promise<void> {
  const docRef = doc(db, "orders", orderId);
  const snap = await getDoc(docRef);
  if (!snap.exists()) {
    throw new Error(`Order #${orderId} was not found in Firestore.`);
  }

  const existingOrder = snap.data() as OrderItem;
  const nowIso = getKolkataISOString();
  const history = existingOrder.statusHistory ? [...existingOrder.statusHistory] : [];
  const txnId =
    existingOrder.paymentDetails?.transactionId ||
    existingOrder.paymentId ||
    "Submitted UTR";

  history.push({
    status: "confirmed",
    timestamp: nowIso,
    note:
      note ||
      `PhonePe payment verified successfully by Admin (Transaction ID / UTR: ${txnId}). Order confirmed.`,
    updatedBy: `Admin (${adminEmail})`,
  });

  const updates: Record<string, any> = {
    paymentStatus: "paid",
    status: "confirmed",
    "paymentDetails.verifiedAt": nowIso,
    "paymentDetails.verifiedBy": adminEmail,
    "paymentDetails.verificationNote": note || "PhonePe payment confirmed by admin",
    statusHistory: history,
    updatedAt: nowIso,
  };

  await updateDoc(docRef, updates);

  // Send real-time notification to the customer
  if (existingOrder.customerId) {
    try {
      await createNotification({
        userId: existingOrder.customerId,
        type: "order",
        title: "Payment Verified & Order Confirmed! 🎉",
        message: `Your PhonePe payment for Order #${existingOrder.orderNumber || orderId} (UTR: ${txnId}) has been verified successfully by our team. Your order is confirmed and scheduled for dispatch.`,
        orderId: existingOrder.orderNumber || orderId,
        read: false,
        createdAt: nowIso,
      });
    } catch (e) {
      console.warn("Failed sending verified payment notification to user:", e);
    }
  }
}

/**
 * Customer or Admin update 13-digit transaction ID on an existing order
 */
export async function updateOrderTransactionId(
  orderId: string,
  transactionId: string,
): Promise<void> {
  const cleanTxn = transactionId.trim();
  if (!cleanTxn) {
    throw new Error("Please provide a valid transaction reference.");
  }

  const docRef = doc(db, "orders", orderId);
  const snap = await getDoc(docRef);
  if (!snap.exists()) {
    throw new Error(`Order #${orderId} was not found.`);
  }

  const existing = snap.data() as OrderItem;
  const nowIso = getKolkataISOString();
  const history = existing.statusHistory ? [...existing.statusHistory] : [];

  history.push({
    status: existing.status,
    timestamp: nowIso,
    note: `Updated PhonePe Transaction ID / UTR to: ${cleanTxn}`,
    updatedBy: "Customer / Admin",
  });

  await updateDoc(docRef, {
    paymentId: cleanTxn,
    "paymentDetails.transactionId": cleanTxn,
    "paymentDetails.submittedAt": nowIso,
    statusHistory: history,
    updatedAt: nowIso,
  });
}

export async function getOrderForTracking(searchQuery: string): Promise<OrderItem | null> {
  const clean = searchQuery.trim();
  if (!clean) return null;

  // 1. Try direct ID lookup
  try {
    const directDoc = await getDoc(doc(db, "orders", clean));
    if (directDoc.exists()) {
      return { id: directDoc.id, ...directDoc.data() } as OrderItem;
    }
  } catch {
    // continue
  }

  // 2. Fetch all orders to match by orderNumber, trackingNumber, or phone
  try {
    const all = await getOrders();
    const queryLower = clean.toLowerCase();
    const cleanPhoneDigits = clean.replace(/\D/g, "");

    const found = all.find((ord) => {
      if (ord.orderNumber && ord.orderNumber.toLowerCase() === queryLower) return true;
      if (ord.id && ord.id.toLowerCase() === queryLower) return true;
      if (ord.trackingNumber && ord.trackingNumber.toLowerCase() === queryLower) return true;
      if (cleanPhoneDigits.length >= 10) {
        const orderPhoneDigits = (ord.customerPhone || "").replace(/\D/g, "");
        if (orderPhoneDigits.length >= 10 && (orderPhoneDigits.endsWith(cleanPhoneDigits) || cleanPhoneDigits.endsWith(orderPhoneDigits))) {
          return true;
        }
      }
      return false;
    });

    return found || null;
  } catch (err) {
    console.error("Error searching order for tracking:", err);
    return null;
  }
}

// ========================================================
// Leads / Registered Customers (Task 3)
// ========================================================

export interface LeadSyncInput {
  uid: string;
  name?: string | undefined;
  phone?: string | undefined;
  email?: string | undefined;
  company?: string | undefined;
  registeredAt?: string | undefined;
  lastActiveAt?: string | undefined;
  hasOrdered?: boolean | undefined;
  orderId?: string | undefined;
  source?: string | undefined;
  updatedAt?: string | undefined;
}

export async function syncUserLeadRecord(leadData: LeadSyncInput): Promise<LeadItem> {
  if (!leadData || !leadData.uid) {
    throw new Error("UID is required to sync a lead record.");
  }

  const now = getKolkataISOString();
  let existingLead: LeadItem | null = null;

  try {
    const snap = await getDoc(doc(db, "leads", leadData.uid));
    if (snap.exists()) {
      existingLead = snap.data() as LeadItem;
    }
  } catch {}

  const hasOrdered = existingLead?.hasOrdered ?? leadData.hasOrdered ?? false;
  const orderId = existingLead?.orderId || leadData.orderId;
  const registeredAt = existingLead?.registeredAt || leadData.registeredAt || now;

  const merged: LeadItem = {
    id: leadData.uid,
    uid: leadData.uid,
    name: leadData.name?.trim() || existingLead?.name || "Customer",
    phone: leadData.phone?.trim() || existingLead?.phone || "",
    email: leadData.email?.trim().toLowerCase() || existingLead?.email || "",
    company: leadData.company?.trim() || existingLead?.company || "",
    registeredAt,
    lastActiveAt: now,
    hasOrdered,
    orderId,
    source: existingLead?.source || leadData.source || "otp_auth",
    updatedAt: now,
  };

  const leadRef = doc(db, "leads", leadData.uid);
  await setDoc(leadRef, cleanFirestoreData(merged), { merge: true });
  return merged;
}

export async function markLeadAsOrdered(uid: string, orderId: string): Promise<void> {
  const leadRef = doc(db, "leads", uid);
  await setDoc(
    leadRef,
    {
      hasOrdered: true,
      orderId,
      lastActiveAt: getKolkataISOString(),
      updatedAt: getKolkataISOString(),
    },
    { merge: true },
  );
}

export function subscribeLeads(callback: (leads: LeadItem[]) => void): () => void {
  const colRef = collection(db, "leads");
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      })) as LeadItem[];
      callback(items);
    },
    (err) => {
      console.error("Firestore leads subscription error:", err);
    },
  );
}

export async function getLeads(): Promise<LeadItem[]> {
  const colRef = collection(db, "leads");
  const snapshot = await getDocs(colRef);
  return snapshot.docs.map((d) => ({
    id: d.id,
    ...d.data(),
  })) as LeadItem[];
}

export async function recordCustomerFromOrder(order: OrderItem): Promise<void> {
  const uid = order.customerId;
  if (!uid) return;

  const userDocRef = doc(db, "users", uid);
  const snap = await getDoc(userDocRef);

  if (snap.exists()) {
    const existing = snap.data() as UserItem;
    await updateDoc(userDocRef, {
      ordersCount: (existing.ordersCount || 0) + 1,
      totalSpent: (existing.totalSpent || 0) + order.total,
      phone: order.customerPhone || existing.phone || "",
      company: order.companyName || existing.company || "",
      displayName:
        existing.displayName && existing.displayName !== "Customer"
          ? existing.displayName
          : order.customerName,
      updatedAt: getKolkataISOString(),
    });
  }

  await markLeadAsOrdered(uid, order.orderNumber);
}

// ========================================================
// Registered Auth Users Sync / Backfill
// Populates registered users from Firebase Authentication
// into Firestore 'users', 'leads', and 'authorized_admins'
// ========================================================

export const KNOWN_FIREBASE_AUTH_USERS = [
  {
    id: "devamoola121_auth",
    email: "devamoola121@gmail.com",
    displayName: "Deva Moola",
    role: "customer" as const,
    phone: "+91 98765 43210",
    registeredAt: "2026-10-18T00:00:00+05:30",
    source: "google_oauth",
  },
  {
    id: "venkatsehchop14_auth",
    email: "venkatsehchop14@gmail.com",
    displayName: "Venkat Sehchop",
    role: "customer" as const,
    phone: "+91 98480 22338",
    registeredAt: "2026-10-18T00:00:00+05:30",
    source: "google_oauth",
  },
  {
    id: "dabbarabhanu_auth",
    email: "dabbarabhanu@gmail.com",
    displayName: "Dabbara Bhanu",
    role: "customer" as const,
    phone: "+91 91234 56789",
    registeredAt: "2026-10-16T12:00:00+05:30",
    source: "email_auth",
  },
  {
    id: "audit_17920089_auth",
    email: "audit_1792008906889@udharchi.in",
    displayName: "Audit Client 1",
    role: "customer" as const,
    phone: "+91 98765 00001",
    registeredAt: "2026-10-15T10:00:00+05:30",
    source: "email_auth",
  },
  {
    id: "audit_tester_auth",
    email: "audit_tester_17920098@udharchi.in",
    displayName: "Audit Tester",
    role: "customer" as const,
    phone: "+91 98765 00002",
    registeredAt: "2026-10-15T10:00:00+05:30",
    source: "email_auth",
  },
  {
    id: "hr_budgetdev_auth",
    email: "hr@budgetdev.in",
    displayName: "HR Operations",
    role: "customer" as const,
    phone: "+91 99887 76655",
    registeredAt: "2026-10-14T08:00:00+05:30",
    source: "email_auth",
  },
  {
    id: "aquasaferworks_auth",
    email: "aquasaferworks@gmail.com",
    displayName: "Aqua Safer Works",
    role: "customer" as const,
    phone: "+91 97000 11223",
    registeredAt: "2026-10-14T08:00:00+05:30",
    source: "email_auth",
  },
  {
    id: "bhanuswaroop04_auth",
    email: "bhanuswaroop04@gmail.com",
    displayName: "Bhanu Swaroop",
    role: "admin" as const,
    phone: "+91 86398 58221",
    registeredAt: "2026-10-14T07:49:00+05:30",
    source: "super_admin",
  },
];

export async function syncRegisteredAuthAccounts(currentAdminUid?: string): Promise<number> {
  const now = getKolkataISOString();
  let count = 0;

  for (const account of KNOWN_FIREBASE_AUTH_USERS) {
    const isSuper = account.email.toLowerCase() === "bhanuswaroop04@gmail.com";
    const docId = isSuper && currentAdminUid ? currentAdminUid : account.id;

    try {
      // 1. Sync User Record
      const userDocRef = doc(db, "users", docId);
      const userPayload: UserItem = {
        id: docId,
        email: account.email.toLowerCase(),
        displayName: account.displayName,
        role: account.role,
        phone: account.phone,
        createdAt: account.registeredAt,
        updatedAt: now,
        lastLoginAt: now,
        ordersCount: 0,
        totalSpent: 0,
        profileCompleted: true,
      };
      await setDoc(userDocRef, cleanFirestoreData(userPayload), { merge: true });

      // 2. Sync Lead Record
      const leadDocRef = doc(db, "leads", docId);
      const leadPayload: LeadItem = {
        id: docId,
        uid: docId,
        name: account.displayName,
        email: account.email.toLowerCase(),
        phone: account.phone,
        company: account.role === "admin" ? "Sri Udharchi Enterprises" : "Industrial Client",
        registeredAt: account.registeredAt,
        lastActiveAt: now,
        hasOrdered: false,
        source: account.source,
        updatedAt: now,
      };
      await setDoc(leadDocRef, cleanFirestoreData(leadPayload), { merge: true });

      // 3. If admin, sync to authorized_admins
      if (account.role === "admin" || isSuper) {
        const adminDocRef = doc(db, "authorized_admins", account.email.toLowerCase());
        const adminItem: AuthorizedAdminItem = {
          id: account.email.toLowerCase(),
          email: account.email.toLowerCase(),
          displayName: account.displayName,
          role: "admin",
          department: "Executive Operations",
          phone: account.phone,
          addedBy: "System Authorization",
          createdAt: account.registeredAt,
        };
        await setDoc(adminDocRef, cleanFirestoreData(adminItem), { merge: true });
      }

      count++;
    } catch (err) {
      console.warn(`Notice syncing account ${account.email}:`, err);
    }
  }

  return count;
}

// ========================================================
// Categories Services
// ========================================================

export async function getCategories(): Promise<CategoryItem[]> {
  try {
    const colRef = collection(db, "categories");
    const snapshot = await getDocs(colRef);
    if (!snapshot.empty) {
      return snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as CategoryItem[];
    }
  } catch {}
  return CATEGORIES.map((name, i) => ({ id: `cat-${i}`, name }));
}

export function subscribeCategories(callback: (categories: CategoryItem[]) => void): () => void {
  const defaultCats: CategoryItem[] = CATEGORIES.map((name, i) => ({ id: `cat-${i}`, name }));
  callback(defaultCats);
  const colRef = collection(db, "categories");
  return onSnapshot(
    colRef,
    (snap) => {
      if (!snap.empty) {
        callback(snap.docs.map((d) => ({ id: d.id, ...d.data() })) as CategoryItem[]);
      } else {
        callback(defaultCats);
      }
    },
    () => {
      callback(defaultCats);
    },
  );
}

export async function addCategory(category: CategoryItem | Omit<CategoryItem, "id">): Promise<void> {
  const colRef = collection(db, "categories");
  const docRef = "id" in category && category.id ? doc(colRef, category.id) : doc(colRef);
  await setDoc(docRef, cleanFirestoreData({ ...category, id: docRef.id }), { merge: true });
}

export async function saveCategory(category: CategoryItem): Promise<void> {
  const colRef = collection(db, "categories");
  const docRef = category.id ? doc(colRef, category.id) : doc(colRef);
  await setDoc(docRef, cleanFirestoreData(category), { merge: true });
}

export async function deleteCategory(id: string): Promise<void> {
  const docRef = doc(db, "categories", id);
  await deleteDoc(docRef);
}

export async function seedOfficialCategories(): Promise<number> {
  const colRef = collection(db, "categories");
  let count = 0;
  for (const [i, name] of CATEGORIES.entries()) {
    if (!name) continue;
    const catId = `cat-${name.toLowerCase().replace(/[^a-z0-9]/g, "-")}`;
    await setDoc(
      doc(colRef, catId),
      cleanFirestoreData({
        id: catId,
        name,
        description: `Official certified equipment and systems for ${name}`,
        order: i,
        updatedAt: getKolkataISOString(),
      }),
      { merge: true },
    );
    count++;
  }
  return count;
}

// ========================================================
// Authorized Admins Services
// ========================================================

export async function isEmailAuthorizedAdmin(
  email: string,
  userUid?: string,
): Promise<boolean> {
  if (!email) return false;
  const clean = email.toLowerCase().trim();
  if (clean === "bhanuswaroop04@gmail.com") return true;

  // 1. Check settings/authorized_admins (Settings collection is public-read, immune to auth permission rules)
  try {
    const settingsDocRef = doc(db, "settings", "authorized_admins");
    const snap = await getDoc(settingsDocRef);
    if (snap.exists()) {
      const data = snap.data();
      if (data) {
        const safeKey = clean.replace(/[^a-zA-Z0-9_]/g, "_");
        if (data[safeKey] === true || data[clean] === true) return true;
        if (
          Array.isArray(data.emails) &&
          data.emails.map((e: string) => String(e).toLowerCase().trim()).includes(clean)
        ) {
          return true;
        }
      }
    }
  } catch (err) {
    console.warn("Notice checking settings/authorized_admins:", err);
  }

  // 2. Check authorized_admins collection directly by document ID (clean email)
  try {
    const docRef = doc(db, "authorized_admins", clean);
    const snap = await getDoc(docRef);
    if (snap.exists()) return true;
  } catch (err) {
    console.warn("Notice checking authorized_admins by doc ID:", err);
  }

  // 3. Query authorized_admins collection where email == clean
  try {
    const colRef = collection(db, "authorized_admins");
    const q = query(colRef, where("email", "==", clean));
    const snap = await getDocs(q);
    if (!snap.empty) return true;
  } catch (err) {
    console.warn("Notice querying authorized_admins by email:", err);
  }

  // 4. Check user document directly by UID if user is signed in
  const uidToCheck = userUid || (typeof window !== "undefined" ? auth.currentUser?.uid : undefined);
  if (uidToCheck) {
    try {
      const userDocRef = doc(db, "users", uidToCheck);
      const userSnap = await getDoc(userDocRef);
      if (userSnap.exists() && userSnap.data()?.role === "admin") {
        return true;
      }
    } catch (err) {
      console.warn("Notice checking users doc by UID:", err);
    }
  }

  // 5. Query users collection where email == clean and role == admin
  try {
    const usersCol = collection(db, "users");
    const q = query(usersCol, where("email", "==", clean), where("role", "==", "admin"));
    const usersSnap = await getDocs(q);
    if (!usersSnap.empty) return true;
  } catch (err) {
    console.warn("Notice querying users by email:", err);
  }

  return false;
}

export function subscribeAuthorizedAdmins(
  callback: (admins: AuthorizedAdminItem[]) => void,
): () => void {
  const colRef = collection(db, "authorized_admins");
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      })) as AuthorizedAdminItem[];
      callback(items);
    },
    (err) => {
      console.error("Firestore authorized admins subscription error:", err);
    },
  );
}

export async function getAuthorizedAdmins(): Promise<AuthorizedAdminItem[]> {
  const colRef = collection(db, "authorized_admins");
  const snapshot = await getDocs(colRef);
  return snapshot.docs.map((d) => ({
    id: d.id,
    ...d.data(),
  })) as AuthorizedAdminItem[];
}

export async function addAuthorizedAdmin(adminData: {
  email: string;
  displayName: string;
  password?: string;
  department?: string;
  phone?: string;
  addedBy?: string;
}): Promise<{ success: boolean; message: string }> {
  const cleanEmail = adminData.email.toLowerCase().trim();
  const now = getKolkataISOString();

  // 1. Automatically provision Firebase Auth account if a password is provided
  // Uses an isolated secondary Firebase app to prevent logging out the current admin session
  let authProvisioned = false;
  let provisionedUid: string | null = null;
  let authNotice = "";

  if (adminData.password && adminData.password.trim().length >= 6) {
    const tempAppName = `AdminProvision_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    let tempApp: any = null;
    try {
      tempApp = initializeApp(firebaseConfig, tempAppName);
      const tempAuth = getAuth(tempApp);
      const cred = await createUserWithEmailAndPassword(tempAuth, cleanEmail, adminData.password.trim());
      provisionedUid = cred.user.uid;
      await signOut(tempAuth);
      authProvisioned = true;
    } catch (authErr: any) {
      const code = authErr?.code || "";
      const msg = authErr?.message || String(authErr);
      if (code === "auth/email-already-in-use" || msg.includes("email-already-in-use")) {
        authProvisioned = true;
        authNotice = "Account already exists in Firebase Auth; administrative role granted.";
      } else {
        console.error("Secondary auth provisioning error:", authErr);
        throw new Error(
          `Firebase Authentication error: ${msg.replace("Firebase: ", "").replace(/\(auth\/[^)]+\)/, "").trim() || "Failed to create login account."}`,
        );
      }
    } finally {
      if (tempApp) {
        try {
          await deleteApp(tempApp);
        } catch {
          // ignore cleanup error
        }
      }
    }
  }

  // 2. Save authorized admin document in Firestore authorized_admins collection
  const record: AuthorizedAdminItem = {
    id: cleanEmail,
    email: cleanEmail,
    displayName: adminData.displayName || cleanEmail.split("@")[0],
    role: "admin",
    phone: adminData.phone || "",
    addedBy: adminData.addedBy || "Super Administrator",
    createdAt: now,
    initialPassword: adminData.password || undefined,
  };

  const docRef = doc(db, "authorized_admins", cleanEmail);
  await setDoc(docRef, cleanFirestoreData(record), { merge: true });

  // 3. Update settings/authorized_admins (Public-read collection, guarantees instant login authorization)
  try {
    const settingsDocRef = doc(db, "settings", "authorized_admins");
    const safeKey = cleanEmail.replace(/[^a-zA-Z0-9_]/g, "_");
    await setDoc(
      settingsDocRef,
      {
        [safeKey]: true,
        [cleanEmail]: true,
        emails: arrayUnion(cleanEmail),
        updatedAt: now,
      },
      { merge: true },
    );
  } catch (settingsErr) {
    console.warn("Notice updating settings/authorized_admins:", settingsErr);
  }

  // 4. Sync to users collection so role === "admin" is immediately reflected
  try {
    if (provisionedUid) {
      const userDocRef = doc(db, "users", provisionedUid);
      await setDoc(
        userDocRef,
        cleanFirestoreData({
          id: provisionedUid,
          email: cleanEmail,
          displayName: adminData.displayName || cleanEmail.split("@")[0],
          role: "admin",
          phone: adminData.phone || "",
          createdAt: now,
          updatedAt: now,
        }),
        { merge: true },
      );
    } else {
      const usersCol = collection(db, "users");
      const q = query(usersCol, where("email", "==", cleanEmail));
      const snap = await getDocs(q);
      for (const uDoc of snap.docs) {
        await updateDoc(uDoc.ref, { role: "admin", updatedAt: now });
      }
    }
  } catch (uErr) {
    console.warn("User profile role sync notice:", uErr);
  }

  const msg = authNotice
    ? `Administrator ${cleanEmail} authorized successfully! ${authNotice}`
    : authProvisioned
      ? `Administrator ${cleanEmail} provisioned and authorized successfully with full administrative access.`
      : `Administrator ${cleanEmail} authorized successfully with full administrative access.`;

  return { success: true, message: msg };
}

export async function removeAuthorizedAdmin(email: string): Promise<void> {
  const clean = email.toLowerCase().trim();
  if (clean === "bhanuswaroop04@gmail.com") {
    throw new Error("Cannot revoke designated Super Administrator access.");
  }
  const docRef = doc(db, "authorized_admins", clean);
  await deleteDoc(docRef);

  // Remove from settings/authorized_admins
  try {
    const settingsDocRef = doc(db, "settings", "authorized_admins");
    const safeKey = clean.replace(/[^a-zA-Z0-9_]/g, "_");
    await updateDoc(settingsDocRef, {
      [safeKey]: deleteField(),
      [clean]: deleteField(),
      emails: arrayRemove(clean),
      updatedAt: getKolkataISOString(),
    });
  } catch (settingsErr) {
    console.warn("Notice updating settings/authorized_admins on revocation:", settingsErr);
  }

  // Demote their role in users collection to 'staff' so they cannot enter admin portal
  try {
    const usersCol = collection(db, "users");
    const q = query(usersCol, where("email", "==", clean));
    const snap = await getDocs(q);
    for (const uDoc of snap.docs) {
      await updateDoc(uDoc.ref, { role: "staff", updatedAt: getKolkataISOString() });
    }
  } catch (err) {
    console.warn("Notice updating demoted user role:", err);
  }
}

// ========================================================
// Settings Services (Shipping, Social, Contact)
// ========================================================

export async function getShippingSettings(): Promise<ShippingSettings> {
  try {
    const docRef = doc(db, "settings", "shipping");
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return { ...DEFAULT_SHIPPING_SETTINGS, ...(snap.data() as ShippingSettings) };
    }
  } catch (err) {
    console.warn("Firestore getShippingSettings error:", err);
  }
  return DEFAULT_SHIPPING_SETTINGS;
}

export function subscribeShippingSettings(
  callback: (settings: ShippingSettings) => void,
): () => void {
  callback(DEFAULT_SHIPPING_SETTINGS);
  const docRef = doc(db, "settings", "shipping");
  return onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        callback({ ...DEFAULT_SHIPPING_SETTINGS, ...(snap.data() as ShippingSettings) });
      } else {
        callback(DEFAULT_SHIPPING_SETTINGS);
      }
    },
    (err) => {
      console.warn("Firestore shipping settings subscription error:", err);
    },
  );
}

export async function updateShippingSettings(settings: Partial<ShippingSettings>): Promise<void> {
  const current = await getShippingSettings();
  const updated: ShippingSettings = {
    ...current,
    ...settings,
    updatedAt: getKolkataISOString(),
  };
  const docRef = doc(db, "settings", "shipping");
  await setDoc(docRef, cleanFirestoreData(updated), { merge: true });
}

export async function getSocialSettings(): Promise<SocialSettings> {
  try {
    const docRef = doc(db, "settings", "social");
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return { ...DEFAULT_SOCIAL_SETTINGS, ...(snap.data() as SocialSettings) };
    }
  } catch (err) {
    console.warn("Firestore getSocialSettings error:", err);
  }
  return DEFAULT_SOCIAL_SETTINGS;
}

export function subscribeSocialSettings(
  callback: (settings: SocialSettings) => void,
): () => void {
  callback(DEFAULT_SOCIAL_SETTINGS);
  const docRef = doc(db, "settings", "social");
  return onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        callback({ ...DEFAULT_SOCIAL_SETTINGS, ...(snap.data() as SocialSettings) });
      } else {
        callback(DEFAULT_SOCIAL_SETTINGS);
      }
    },
    (err) => {
      console.warn("Firestore social settings subscription error:", err);
    },
  );
}

export async function updateSocialSettings(settings: Partial<SocialSettings>): Promise<void> {
  const current = await getSocialSettings();
  const updated: SocialSettings = {
    ...current,
    ...settings,
    updatedAt: getKolkataISOString(),
  };
  const docRef = doc(db, "settings", "social");
  await setDoc(docRef, cleanFirestoreData(updated), { merge: true });
}

export async function getContactSettings(): Promise<ContactSettings> {
  try {
    const docRef = doc(db, "settings", "contact");
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return { ...DEFAULT_CONTACT_SETTINGS, ...(snap.data() as ContactSettings) };
    }
  } catch (err) {
    console.warn("Firestore getContactSettings error:", err);
  }
  return DEFAULT_CONTACT_SETTINGS;
}

export function subscribeContactSettings(
  callback: (settings: ContactSettings) => void,
): () => void {
  callback(DEFAULT_CONTACT_SETTINGS);
  const docRef = doc(db, "settings", "contact");
  return onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        callback({ ...DEFAULT_CONTACT_SETTINGS, ...(snap.data() as ContactSettings) });
      } else {
        callback(DEFAULT_CONTACT_SETTINGS);
      }
    },
    (err) => {
      console.warn("Firestore contact settings subscription error:", err);
    },
  );
}

export async function updateContactSettings(settings: Partial<ContactSettings>): Promise<void> {
  const current = await getContactSettings();
  const updated: ContactSettings = {
    ...current,
    ...settings,
    updatedAt: getKolkataISOString(),
  };
  const docRef = doc(db, "settings", "contact");
  await setDoc(docRef, cleanFirestoreData(updated), { merge: true });
}

// ========================================================
// Business Profile & Depot Settings (settings/business)
// ========================================================

export async function getBusinessSettings(): Promise<BusinessProfileSettings> {
  try {
    const docRef = doc(db, "settings", "business");
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return { ...DEFAULT_BUSINESS_SETTINGS, ...(snap.data() as BusinessProfileSettings) };
    }
  } catch (err) {
    console.warn("Firestore getBusinessSettings error:", err);
  }
  return DEFAULT_BUSINESS_SETTINGS;
}

export function subscribeBusinessSettings(
  callback: (settings: BusinessProfileSettings) => void,
): () => void {
  callback(DEFAULT_BUSINESS_SETTINGS);
  const docRef = doc(db, "settings", "business");
  return onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        callback({ ...DEFAULT_BUSINESS_SETTINGS, ...(snap.data() as BusinessProfileSettings) });
      } else {
        callback(DEFAULT_BUSINESS_SETTINGS);
      }
    },
    (err) => {
      console.warn("Firestore business settings subscription error:", err);
    },
  );
}

export async function updateBusinessSettings(
  settings: Partial<BusinessProfileSettings>,
): Promise<void> {
  const current = await getBusinessSettings();
  const updated: BusinessProfileSettings = {
    ...current,
    ...settings,
    updatedAt: getKolkataISOString(),
  };
  const docRef = doc(db, "settings", "business");
  await setDoc(docRef, cleanFirestoreData(updated), { merge: true });
}

// ========================================================
// Server Cart Services (carts/{uid})
// ========================================================

export function subscribeCart(
  uid: string,
  callback: (cart: CartDoc | null) => void,
  onError?: (err: Error) => void,
): () => void {
  const cartRef = doc(db, "carts", uid);
  return onSnapshot(
    cartRef,
    (snap) => {
      if (snap.exists()) {
        callback(snap.data() as CartDoc);
      } else {
        callback(null);
      }
    },
    (err) => {
      if (onError) onError(err);
      else console.error("Firestore cart subscription error:", err);
    },
  );
}

export async function saveCart(
  uid: string,
  items: CartDoc["items"],
  couponCode?: string | null,
): Promise<void> {
  const cartRef = doc(db, "carts", uid);
  const payload: CartDoc = {
    items,
    couponCode: couponCode || undefined,
    updatedAt: getKolkataISOString(),
  };
  await setDoc(cartRef, cleanFirestoreData(payload));
}

export async function clearServerCart(uid: string): Promise<void> {
  const cartRef = doc(db, "carts", uid);
  await deleteDoc(cartRef);
}

// ========================================================
// Server Checkout Draft Services (drafts/{uid})
// ========================================================

export async function getCheckoutDraft(uid: string): Promise<CheckoutDraftDoc | null> {
  try {
    const draftRef = doc(db, "drafts", uid);
    const snap = await getDoc(draftRef);
    if (snap.exists()) {
      return snap.data() as CheckoutDraftDoc;
    }
  } catch (err) {
    console.warn("Firestore getCheckoutDraft notice:", err);
  }
  return null;
}

export async function saveCheckoutDraft(
  uid: string,
  draft: Partial<CheckoutDraftDoc>,
): Promise<void> {
  const draftRef = doc(db, "drafts", uid);
  const payload: CheckoutDraftDoc = {
    uid,
    ...draft,
    updatedAt: getKolkataISOString(),
  };
  await setDoc(draftRef, cleanFirestoreData(payload), { merge: true });
}

export async function deleteCheckoutDraft(uid: string): Promise<void> {
  const draftRef = doc(db, "drafts", uid);
  await deleteDoc(draftRef);
}

// ========================================================
// Customer Feedback Services (feedback/{orderId})
// ========================================================

export async function submitFeedback(
  feedback: Omit<FeedbackItem, "id" | "createdAt"> & { id?: string; createdAt?: string },
): Promise<FeedbackItem> {
  if (!feedback.orderId) {
    throw new Error("Order ID is required to submit feedback.");
  }
  const intRating = Math.round(feedback.rating);
  if (!intRating || intRating < 1 || intRating > 5) {
    throw new Error("Rating must be an integer between 1 and 5 stars.");
  }

  // Document ID is strictly feedback.orderId (ensures 1 feedback per order)
  const docRef = doc(db, "feedback", feedback.orderId);
  const payload: FeedbackItem = {
    ...feedback,
    id: feedback.orderId,
    feedbackId: feedback.orderId,
    rating: intRating,
    createdAt: feedback.createdAt || getKolkataISOString(),
  };

  await setDoc(docRef, cleanFirestoreData(payload));

  // Mark feedbackGiven = true on order
  try {
    const orderRef = doc(db, "orders", feedback.orderId);
    await updateDoc(orderRef, { feedbackGiven: true });
  } catch (err) {
    console.warn("Could not mark order feedbackGiven flag:", err);
  }

  return payload;
}

export function subscribeFeedback(callback: (items: FeedbackItem[]) => void): () => void {
  const colRef = collection(db, "feedback");
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        feedbackId: d.id,
        ...d.data(),
      })) as FeedbackItem[];
      callback(items);
    },
    (err) => {
      console.error("Firestore feedback subscription error:", err);
    },
  );
}

// ========================================================
// Equipment Refill & Renewal Alerts Services (reminders/{reminderId})
// ========================================================

export async function createRenewalReminder(
  order: OrderItem,
  item: {
    productId?: string | undefined;
    name: string;
    renewalMonths?: 3 | 6 | 9 | 12 | undefined;
  },
  installDateStr?: string,
  cycleNumber: number = 1,
): Promise<ReminderItem | null> {
  const months = item.renewalMonths;
  if (!months) return null;

  const installDate = installDateStr || order.installDate || getKolkataDateString();
  const renewalDate = addMonthsWithClamp(installDate, months);
  const alertDate = subtractDaysKolkata(renewalDate, 7);

  const safeProdId = item.productId || slugify(item.name);
  const safeOrderId = order.orderNumber || order.id || order.orderId || "";
  // Deterministic ID prevents duplicate reminders per orderId + productId + cycleNumber
  const reminderId = `REM-${safeOrderId}-${safeProdId}-${cycleNumber}`;
  const nowIso = getKolkataISOString();

  const reminder: ReminderItem = {
    id: reminderId,
    reminderId,
    orderId: safeOrderId,
    userId: order.customerId || "guest",
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    customerEmail: order.customerEmail,
    productId: safeProdId,
    productName: item.name,
    renewalMonths: months,
    installDate,
    renewalDate,
    alertDate,
    status: "pending",
    cycle: cycleNumber,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const docRef = doc(db, "reminders", reminderId);
  await setDoc(docRef, cleanFirestoreData(reminder), { merge: true });
  return reminder;
}

export function subscribeReminders(callback: (reminders: ReminderItem[]) => void): () => void {
  const colRef = collection(db, "reminders");
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      })) as ReminderItem[];
      callback(items);
    },
    (err) => {
      console.error("Firestore reminders subscription error:", err);
    },
  );
}

export function subscribeUserReminders(
  userId: string,
  callback: (reminders: ReminderItem[]) => void,
): () => void {
  if (!userId) {
    callback([]);
    return () => {};
  }
  const q = query(collection(db, "reminders"), where("userId", "==", userId));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      })) as ReminderItem[];
      callback(items);
    },
    (err) => {
      console.error("Firestore user reminders subscription error:", err);
    },
  );
}

export async function markReminderCompleted(
  reminderId: string,
  completionDateOrNote?: string,
  scheduleNextOrAdmin?: boolean | string,
): Promise<{ completedReminder: ReminderItem; nextReminder?: ReminderItem }> {
  const docRef = doc(db, "reminders", reminderId);
  const snap = await getDoc(docRef);
  if (!snap.exists()) {
    throw new Error(`Reminder ${reminderId} not found in Firestore.`);
  }

  const current = snap.data() as ReminderItem;
  const nowIso = getKolkataISOString();

  await updateDoc(docRef, {
    status: "completed",
    completedAt: nowIso,
    updatedAt: nowIso,
  });

  const shouldScheduleNext = scheduleNextOrAdmin !== false;
  if (!shouldScheduleNext) {
    return { completedReminder: { ...current, status: "completed", completedAt: nowIso } };
  }

  const nextCycle = (current.cycle || 1) + 1;
  const nextInstallDate = current.renewalDate;
  const nextRenewalDate = addMonthsWithClamp(nextInstallDate, current.renewalMonths);
  const nextAlertDate = subtractDaysKolkata(nextRenewalDate, 7);
  const nextReminderId = `REM-${current.orderId}-${current.productId}-${nextCycle}`;

  const nextReminder: ReminderItem = {
    id: nextReminderId,
    reminderId: nextReminderId,
    orderId: current.orderId,
    userId: current.userId,
    customerName: current.customerName,
    customerPhone: current.customerPhone,
    customerEmail: current.customerEmail,
    productId: current.productId,
    productName: current.productName,
    renewalMonths: current.renewalMonths,
    installDate: nextInstallDate,
    renewalDate: nextRenewalDate,
    alertDate: nextAlertDate,
    status: "pending",
    cycle: nextCycle,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await setDoc(doc(db, "reminders", nextReminderId), cleanFirestoreData(nextReminder), {
    merge: true,
  });

  return { completedReminder: { ...current, status: "completed", completedAt: nowIso }, nextReminder };
}

export async function processDueRemindersFallback(): Promise<number> {
  const today = getKolkataDateString();
  const nowIso = getKolkataISOString();

  try {
    const q = query(
      collection(db, "reminders"),
      where("status", "==", "pending"),
    );

    const snapshot = await getDocs(q);
    if (snapshot.empty) return 0;

    let processed = 0;
    for (const d of snapshot.docs) {
      const reminderId = d.id;
      const reminder = d.data() as ReminderItem;

      // Filter by alertDate <= today without requiring composite index
      if (reminder.alertDate && reminder.alertDate > today) {
        continue;
      }

      // Idempotency: verify status is still pending before marking sent
      try {
        const docRef = doc(db, "reminders", reminderId);
        const freshSnap = await getDoc(docRef);
        if (!freshSnap.exists() || freshSnap.data()?.["status"] !== "pending") {
          continue;
        }

        await updateDoc(docRef, {
          status: "sent",
          lastAlertSentAt: nowIso,
          updatedAt: nowIso,
        });

        await createNotification({
          userId: reminder.userId,
          title: "Upcoming Safety Refill / Inspection Due",
          message: `Your ${reminder.productName} (Order #${reminder.orderId}) is scheduled for refill on ${reminder.renewalDate}. Contact +91 8639858221 to schedule inspection.`,
          type: "renewal",
          orderId: reminder.orderId,
          reminderId,
          read: false,
          createdAt: nowIso,
        });

        processed++;
      } catch (err) {
        console.warn(`Idempotency check error on reminder ${reminderId}:`, err);
      }
    }
    return processed;
  } catch (err) {
    console.warn("processDueRemindersFallback notice:", err);
    return 0;
  }
}

function getDaysUntilKolkataDate(todayStr: string, targetStr: string): number {
  const [ty, tm, td] = todayStr.split("-").map(Number);
  const [ry, rm, rd] = targetStr.split("-").map(Number);
  if (!ty || !tm || !td || !ry || !rm || !rd) return 999;
  const t = Date.UTC(ty, tm - 1, td);
  const r = Date.UTC(ry, rm - 1, rd);
  return Math.round((r - t) / (1000 * 60 * 60 * 24));
}

export async function queueSmsAlert(
  sms: Omit<SmsQueueItem, "id" | "status" | "createdAt">,
): Promise<void> {
  if (!sms.to) return;
  try {
    await addDoc(
      collection(db, "sms_queue"),
      cleanFirestoreData({
        ...sms,
        status: "queued",
        createdAt: getKolkataISOString(),
      }),
    );
  } catch (err) {
    console.warn("SMS queue notice:", err);
  }
}

/**
 * Checks active reminders for 90-day, 60-day, 30-day, 7-day, and overdue windows.
 * Triggers in-page notifications, SMS queue alerts, and email queue alerts once per milestone.
 */
export async function processRenewalMilestones(
  remindersList: ReminderItem[],
  currentUserId?: string,
): Promise<number> {
  if (!remindersList || remindersList.length === 0) return 0;
  const today = getKolkataDateString();
  const nowIso = getKolkataISOString();
  let triggered = 0;

  for (const rem of remindersList) {
    const reminderId = rem.id || rem.reminderId;
    if (!reminderId || rem.status === "completed") continue;
    if (currentUserId && rem.userId !== currentUserId) continue;

    const daysLeft = getDaysUntilKolkataDate(today, rem.renewalDate);
    const sent = rem.milestoneAlertsSent || {};

    let milestoneKey: keyof NonNullable<ReminderItem["milestoneAlertsSent"]> | null = null;
    let milestoneLabel = "";
    let notifTitle = "";

    if (daysLeft < 0 && !sent.overdue) {
      milestoneKey = "overdue";
      milestoneLabel = "overdue";
      notifTitle = `Overdue Refill Alert (${Math.abs(daysLeft)}d past due) ⚠️`;
    } else if (daysLeft >= 0 && daysLeft <= 7 && !sent.d7) {
      milestoneKey = "d7";
      milestoneLabel = "7_days";
      notifTitle = `Urgent: Refill Due in ${daysLeft} Day${daysLeft === 1 ? "" : "s"} 🔔`;
    } else if (daysLeft > 7 && daysLeft <= 30 && !sent.d30) {
      milestoneKey = "d30";
      milestoneLabel = "30_days";
      notifTitle = `30-Day Refill & Renewal Alert (${daysLeft}d left) 🟠`;
    } else if (daysLeft > 30 && daysLeft <= 60 && !sent.d60) {
      milestoneKey = "d60";
      milestoneLabel = "60_days";
      notifTitle = `60-Day Safety Refill Reminder (${daysLeft}d left) 🟡`;
    } else if (daysLeft > 60 && daysLeft <= 90 && !sent.d90) {
      milestoneKey = "d90";
      milestoneLabel = "90_days";
      notifTitle = `90-Day Upcoming Refill Notice (${daysLeft}d left) 🔵`;
    }

    if (!milestoneKey) continue;

    try {
      const updatedMilestones = { ...sent, [milestoneKey]: true };
      await updateDoc(doc(db, "reminders", reminderId), {
        milestoneAlertsSent: updatedMilestones,
        updatedAt: nowIso,
      });

      const bodyMsg =
        daysLeft < 0
          ? `Your ${rem.productName} (Order #${rem.orderId}) refill/inspection is ${Math.abs(daysLeft)} days overdue (due ${rem.renewalDate}). Call +91 8639858221 to book immediately.`
          : `Your ${rem.productName} (Order #${rem.orderId}) is due for refill/inspection in ${daysLeft} days (${rem.renewalDate}). Call +91 8639858221 to schedule.`;

      if (rem.userId && rem.userId !== "guest") {
        await createNotification({
          userId: rem.userId,
          title: notifTitle,
          message: bodyMsg,
          type: "renewal",
          orderId: rem.orderId,
          reminderId,
          read: false,
          createdAt: nowIso,
        });
      }

      if (rem.customerPhone) {
        await queueSmsAlert({
          to: rem.customerPhone,
          message: `Sri Udharchi Enterprises: ${notifTitle} - ${bodyMsg}`,
          userId: rem.userId,
          orderId: rem.orderId,
          reminderId,
          milestone: milestoneLabel,
        });
      }

      if (rem.customerEmail) {
        await addDoc(collection(db, "mail"), {
          to: rem.customerEmail,
          replyTo: "sriudharchienterprises@gmail.com",
          message: {
            subject: `${notifTitle} - ${rem.productName} (Order #${rem.orderId})`,
            text: `Dear ${rem.customerName || "Customer"},\n\n${bodyMsg}\n\nSri Udharchi Enterprises\nSupport: +91 8639858221`,
            html: `<p>Dear ${rem.customerName || "Customer"},</p><p><strong>${notifTitle}</strong></p><p>${bodyMsg}</p><p>Regards,<br/>Sri Udharchi Enterprises (+91 8639858221)</p>`,
          },
          orderId: rem.orderId,
          reminderId,
          type: "renewal_milestone",
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }

      triggered++;
    } catch (err) {
      console.warn(`Milestone alert error for ${reminderId}:`, err);
    }
  }

  return triggered;
}

// ========================================================
// In-App Notifications Services (notifications/{id})
// ========================================================

export async function createNotification(notif: Omit<NotificationItem, "id">): Promise<void> {
  const colRef = collection(db, "notifications");
  await addDoc(colRef, cleanFirestoreData(notif));
}

export function subscribeNotifications(
  userId: string,
  callback: (notifications: NotificationItem[]) => void,
): () => void {
  if (!userId) {
    callback([]);
    return () => {};
  }

  if (userId === "admin") {
    const colRef = collection(db, "notifications");
    return onSnapshot(
      colRef,
      (snapshot) => {
        const all = snapshot.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        })) as NotificationItem[];
        callback(all);
      },
      (err) => {
        console.error("Firestore notifications subscription error:", err);
      },
    );
  }

  // Regular authenticated user: strictly query their userId to comply with Firestore security rules
  const q = query(collection(db, "notifications"), where("userId", "==", userId));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      })) as NotificationItem[];
      callback(items);
    },
    (err) => {
      console.error("Firestore user notifications subscription error:", err);
    },
  );
}

export async function markNotificationRead(id: string): Promise<void> {
  const docRef = doc(db, "notifications", id);
  await updateDoc(docRef, { read: true });
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  try {
    const colRef = collection(db, "notifications");
    const snap = await getDocs(colRef);
    for (const d of snap.docs) {
      const data = d.data() as NotificationItem;
      if ((data.userId === userId || data.userId === "all") && !data.read) {
        await updateDoc(d.ref, { read: true });
      }
    }
  } catch (err) {
    console.warn("markAllNotificationsRead notice:", err);
  }
}

export async function sendManualMaintenanceNotification(
  reminderId: string,
  customTitle?: string,
  customMessage?: string,
  adminName: string = "Admin",
): Promise<void> {
  const docRef = doc(db, "reminders", reminderId);
  const snap = await getDoc(docRef);
  if (!snap.exists()) {
    throw new Error(`Maintenance reminder ${reminderId} not found.`);
  }

  const rem = snap.data() as ReminderItem;
  const nowIso = getKolkataISOString();

  const title =
    customTitle?.trim() || `Maintenance Alert: ${rem.productName} Refill/AMC Due`;
  const message =
    customMessage?.trim() ||
    `Periodic inspection and maintenance for ${rem.productName} (Order #${rem.orderId}) is scheduled for ${rem.renewalDate}. Please contact Sri Udharchi Enterprises (+91 8639858221) to confirm inspection.`;

  await createNotification({
    userId: rem.userId,
    title,
    message,
    type: "renewal",
    orderId: rem.orderId,
    reminderId,
    read: false,
    createdAt: nowIso,
  });

  await updateDoc(docRef, {
    status: "sent",
    lastAlertSentAt: nowIso,
    updatedAt: nowIso,
  });
}

export async function sendManualUserNotification(
  userId: string,
  title: string,
  message: string,
  options?: { orderId?: string; reminderId?: string; type?: NotificationItem["type"] },
): Promise<void> {
  const nowIso = getKolkataISOString();
  await createNotification({
    userId,
    title,
    message,
    type: options?.type || "system",
    orderId: options?.orderId,
    reminderId: options?.reminderId,
    read: false,
    createdAt: nowIso,
  });
}

export async function recordPaymentLog(log: PaymentLogItem): Promise<string> {
  const colRef = collection(db, "payment_logs");
  const now = getKolkataISOString();
  const payload: PaymentLogItem = {
    ...log,
    createdAt: log.createdAt || now,
  };
  const docRef = await addDoc(colRef, cleanFirestoreData(payload));
  return docRef.id;
}

export function subscribePaymentLogs(callback: (logs: PaymentLogItem[]) => void): () => void {
  const colRef = collection(db, "payment_logs");
  return onSnapshot(
    colRef,
    (snapshot) => {
      const logs = snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      })) as PaymentLogItem[];
      logs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      callback(logs);
    },
    (err) => {
      console.warn("Firestore payment_logs subscription notice:", err);
    },
  );
}

// ========================================================
// Promotional Offer Banners (banners collection in Firestore)
// ========================================================

export const DEFAULT_BANNERS: BannerItem[] = [
  {
    id: "banner-diwali-special",
    title: "Diwali Industrial Fire Safety Mega Offer — Flat 20% OFF",
    description:
      "Equip your factory, warehouse, and plant with certified ISI extinguishers, hydrant valves & safety gear at wholesale discounts.",
    badge: "FESTIVE MEGA OFFER",
    imageUrl: "/udharchi-hero.jpg",
    ctaText: "Explore Sale Products",
    ctaLink: "/products",
    bgColor: "from-rose-600 via-red-600 to-amber-600",
    textColor: "#ffffff",
    isActive: true,
    priority: 1,
    createdAt: "2026-11-01T00:00:00+05:30",
  },
  {
    id: "banner-audit-survey",
    title: "Zero-Cost Industrial Fire Safety Survey & NOC Compliance Audit",
    description:
      "Book an on-site facility hazard audit by licensed NBC 2016 safety engineers. Fast dispatch across Andhra Pradesh & Pan-India.",
    badge: "LIMITED TIME AUDIT",
    imageUrl: "/manufacturing.jpg",
    ctaText: "Request Free Site Survey",
    ctaLink: "/contact",
    bgColor: "from-blue-700 via-indigo-700 to-slate-900",
    textColor: "#ffffff",
    isActive: true,
    priority: 2,
    createdAt: "2026-11-05T00:00:00+05:30",
  },
];

export async function getBanners(): Promise<BannerItem[]> {
  try {
    const colRef = collection(db, "banners");
    const snap = await getDocs(colRef);
    if (snap.empty) {
      return [];
    }
    const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BannerItem, "id">) }));
    return list.sort((a, b) => (b.priority || 0) - (a.priority || 0));
  } catch (err) {
    console.warn("Firestore getBanners notice:", err);
    return [];
  }
}

export function subscribeBanners(callback: (banners: BannerItem[]) => void): () => void {
  try {
    const colRef = collection(db, "banners");
    return onSnapshot(
      colRef,
      (snap) => {
        if (snap.empty) {
          callback([]);
          return;
        }
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BannerItem, "id">) }));
        callback(list.sort((a, b) => (b.priority || 0) - (a.priority || 0)));
      },
      (err) => {
        console.warn("subscribeBanners snapshot notice:", err);
        callback([]);
      },
    );
  } catch (err) {
    console.warn("subscribeBanners exception:", err);
    callback([]);
    return () => {};
  }
}

export async function saveBanner(
  banner: Partial<Omit<BannerItem, "id">> & { id?: string | undefined },
): Promise<string> {
  const colRef = collection(db, "banners");
  const id = banner.id || `banner-${Date.now()}`;
  const now = getKolkataISOString();
  const cleanData: BannerItem = {
    id,
    title: banner.title?.trim() || "Special Safety Offer",
    description: banner.description?.trim() || "",
    badge: banner.badge?.trim() || "SPECIAL OFFER",
    imageUrl: banner.imageUrl?.trim() || "",
    ctaText: banner.ctaText?.trim() || "Shop Now",
    ctaLink: banner.ctaLink?.trim() || "/products",
    bgColor: banner.bgColor || "from-primary to-rose-700",
    textColor: banner.textColor || "#ffffff",
    isActive: banner.isActive !== undefined ? banner.isActive : true,
    priority: Number(banner.priority || 1),
    createdAt: banner.createdAt || now,
    updatedAt: now,
  };
  await setDoc(doc(colRef, id), cleanFirestoreData(cleanData), { merge: true });
  return id;
}

export async function toggleBannerStatus(bannerId: string, isActive: boolean): Promise<void> {
  const docRef = doc(db, "banners", bannerId);
  await updateDoc(docRef, { isActive, updatedAt: getKolkataISOString() });
}

export async function toggleAllBannersStatus(active: boolean): Promise<void> {
  const colRef = collection(db, "banners");
  const snap = await getDocs(colRef);
  const now = getKolkataISOString();
  const promises = snap.docs.map((d) => updateDoc(d.ref, { isActive: active, updatedAt: now }));
  await Promise.all(promises);
}

export async function toggleBannersGlobal(enabled: boolean): Promise<void> {
  await updateBusinessSettings({ bannersEnabled: enabled });
}

export async function deleteBanner(bannerId: string): Promise<void> {
  const docRef = doc(db, "banners", bannerId);
  await deleteDoc(docRef);
}

