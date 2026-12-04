import { useNavigate } from "react-router-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import { TopBar } from "@/components/TopBar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { useCart } from "@/store/cart";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Minus, Plus, Trash2, Loader2, ShoppingBag, Clock, Upload, CheckCircle2, Copy } from "lucide-react";
import { toast } from "sonner";
import imageCompression from "browser-image-compression";
import { formatPickupTime } from "@/lib/pickupTime";
import { clearCheckoutDraft, loadCheckoutDraft, saveCheckoutDraft } from "@/lib/checkoutDraft";

const SERVICE_FEE = 25;
const MIN_LEAD_MIN = 15;
const PICKUP_TIME_BUFFER_MIN = 5;
const CLIENT_MIN_LEAD_MIN = MIN_LEAD_MIN + PICKUP_TIME_BUFFER_MIN;
const SLOT_INTERVAL_MIN = 5;
const MAX_LOOKAHEAD_MIN = 120;

const BANK_DETAILS = {
  name: "MUHAMMAD RAAHIM SIDDIQUI",
  bank: "Meezan Bank",
  account: "01980110880540",
};

const ceilToInterval = (d: Date, intervalMin: number) => {
  const ms = intervalMin * 60 * 1000;
  return new Date(Math.ceil(d.getTime() / ms) * ms);
};
const formatSlot = (d: Date) => formatPickupTime(d);

const Cart = () => {
  const navigate = useNavigate();
  const cart = useCart();
  const { user, studentUniversityIds } = useAuth();
  const [restoredDraft] = useState(() => loadCheckoutDraft(user?.id ?? null));
  const [notes, setNotes] = useState(restoredDraft.notes);
  const [submitting, setSubmitting] = useState(false);
  const [pickupIso, setPickupIso] = useState(restoredDraft.pickupIso);
  const [now, setNow] = useState(() => new Date());

  // Payment proof state
  const [proofPreview, setProofPreview] = useState<string | null>(restoredDraft.proofUrl);
  const [proofUrl, setProofUrl] = useState<string | null>(restoredDraft.proofUrl);
  const [proofTotal, setProofTotal] = useState<number | null>(restoredDraft.proofTotal);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [menuChecking, setMenuChecking] = useState(true);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [restaurantOpen, setRestaurantOpen] = useState(false);
  const cartOwnerUserId = cart.ownerUserId;
  const cartUniversityId = cart.universityId;
  const cartItemCount = cart.items.length;
  const clearCart = cart.clear;
  const updateCartItem = cart.updateItem;

  const cartMatchesStudent = Boolean(
    user &&
    cartOwnerUserId === user.id &&
    cartUniversityId &&
    studentUniversityIds.includes(cartUniversityId),
  );
  const items = cartMatchesStudent ? cart.items : [];
  const vendorId = items[0]?.restaurantId;
  const vendorName = items[0]?.restaurantName;
  const itemIds = items.map((item) => item.id).sort().join(",");

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (cartItemCount > 0 && !cartMatchesStudent) clearCart();
  }, [cartItemCount, cartMatchesStudent, clearCart]);

  useEffect(() => {
    if (!user || !cartMatchesStudent) return;
    saveCheckoutDraft(user.id, { notes, pickupIso, proofUrl, proofTotal });
  }, [cartMatchesStudent, notes, pickupIso, proofTotal, proofUrl, user]);

  useEffect(() => {
    return () => {
      if (proofPreview) URL.revokeObjectURL(proofPreview);
    };
  }, [proofPreview]);

  useEffect(() => {
    if (!cartMatchesStudent || !vendorId || !cartUniversityId) {
      setMenuChecking(false);
      setMenuError(null);
      setRestaurantOpen(false);
      return;
    }

    let active = true;
    setMenuChecking(true);
    setMenuError(null);

    const validateCart = async () => {
      const [{ data: restaurant, error: restaurantError }, { data: menuItems, error: menuError }] = await Promise.all([
        supabase
          .from("restaurants")
          .select("id,is_open")
          .eq("id", vendorId)
          .eq("university_id", cartUniversityId)
          .maybeSingle(),
        supabase
          .from("menu_items")
          .select("id,name,price,is_available")
          .eq("restaurant_id", vendorId)
          .in("id", itemIds.split(",").filter(Boolean)),
      ]);

      if (!active) return;
      if (restaurantError || menuError) {
        console.error("Unable to validate the cart:", restaurantError?.message ?? menuError?.message);
        setMenuError("We couldn't check current menu availability. Please refresh and try again.");
        setMenuChecking(false);
        return;
      }
      if (!restaurant) {
        setMenuError("This restaurant is no longer available at your university.");
        setMenuChecking(false);
        return;
      }

      setRestaurantOpen(restaurant.is_open);
      const currentItems = new Map((menuItems ?? []).map((item) => [item.id, item]));
      itemIds.split(",").filter(Boolean).forEach((itemId) => {
        const current = currentItems.get(itemId);
        updateCartItem(itemId, current
          ? { name: current.name, price: Number(current.price), isAvailable: current.is_available }
          : { isAvailable: false });
      });
      setMenuChecking(false);
    };

    void validateCart().catch((error: unknown) => {
      if (!active) return;
      console.error("Unable to validate the cart:", error);
      setMenuError("We couldn't check current menu availability. Please refresh and try again.");
      setMenuChecking(false);
    });

    return () => { active = false; };
  }, [cartMatchesStudent, cartUniversityId, itemIds, updateCartItem, vendorId]);

  const slots = useMemo(() => {
    const earliest = ceilToInterval(new Date(now.getTime() + CLIENT_MIN_LEAD_MIN * 60_000), SLOT_INTERVAL_MIN);
    const out: Date[] = [];
    const latest = now.getTime() + MAX_LOOKAHEAD_MIN * 60_000;
    for (let slot = earliest.getTime(); slot <= latest; slot += SLOT_INTERVAL_MIN * 60_000) {
      out.push(new Date(slot));
    }
    return out;
  }, [now]);

  useEffect(() => {
    if (slots.length === 0) return;
    const earliestMs = slots[0].getTime();
    if (!pickupIso || new Date(pickupIso).getTime() < earliestMs) {
      setPickupIso(slots[0].toISOString());
    }
  }, [slots, pickupIso]);

  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const total = subtotal + (items.length > 0 ? SERVICE_FEE : 0);

  const handleProofSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please upload an image file");
      return;
    }
    setUploading(true);
    setProofUrl(null);
    setProofTotal(null);
    const proofForTotal = total;

    try {
      const compressed = await imageCompression(file, {
        maxSizeMB: 0.5,
        maxWidthOrHeight: 1600,
        useWebWorker: true,
        fileType: "image/jpeg",
      });

      const ext = "jpg";
      const filePath = `${user.id}/${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("payment-proofs")
        .upload(filePath, compressed, { upsert: false, contentType: "image/jpeg" });
      if (upErr) throw upErr;

      const { data: pub } = supabase.storage.from("payment-proofs").getPublicUrl(filePath);
      setProofPreview(URL.createObjectURL(compressed));
      setProofUrl(pub.publicUrl);
      setProofTotal(proofForTotal);
      toast.success("Payment proof uploaded");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Upload failed";
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  const copyAccount = async () => {
    try {
      await navigator.clipboard.writeText(BANK_DETAILS.account);
      toast.success("Account number copied");
    } catch {
      toast.error("Could not copy the account number");
    }
  };

  const placeOrder = async () => {
    if (!user || !cartMatchesStudent || !vendorId || items.length === 0) return;
    if (menuChecking || menuError || !restaurantOpen || items.some((item) => !item.isAvailable)) {
      toast.error("Please resolve the menu availability issues before placing your order");
      return;
    }
    if (!pickupIso) { toast.error("Please pick a pickup time"); return; }
    if (new Date(pickupIso).getTime() < Date.now() + CLIENT_MIN_LEAD_MIN * 60_000) {
      const earliestPickup = ceilToInterval(
        new Date(Date.now() + CLIENT_MIN_LEAD_MIN * 60_000),
        SLOT_INTERVAL_MIN,
      );
      setPickupIso(earliestPickup.toISOString());
      toast.error(`Pickup time must be at least ${CLIENT_MIN_LEAD_MIN} minutes from now. Choose the updated time and try again.`);
      return;
    }
    if (!proofUrl || proofTotal !== total) {
      toast.error("Please upload a payment receipt for the current total");
      return;
    }
    setSubmitting(true);

    try {
      const { data: orderId, error } = await supabase.rpc("place_student_order", {
        _restaurant_id: vendorId,
        _items: items.map((item) => ({ menu_item_id: item.id, quantity: item.quantity })),
        _pickup_time: pickupIso,
        _notes: notes.trim() || null,
        _payment_proof_url: proofUrl,
      });
      if (error) throw error;
      if (!orderId) throw new Error("The order could not be confirmed. Please try again.");

      clearCheckoutDraft(user.id);
      cart.clear();
      toast.success("Order placed!");
      navigate(`/order/${orderId}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not place order");
    } finally {
      setSubmitting(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="min-h-screen bg-background">
        <TopBar />
        <div className="container flex flex-col items-center py-24 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted">
            <ShoppingBag className="h-7 w-7 text-muted-foreground" />
          </div>
          <h2 className="mt-4 font-display text-xl font-bold text-navy">Your cart is empty</h2>
          <p className="mt-1 text-sm text-muted-foreground">Browse a restaurant to start ordering.</p>
          <Button onClick={() => navigate("/")} variant="cta" size="lg" className="mt-6">
            Explore restaurants
          </Button>
        </div>
      </div>
    );
  }

  const canConfirm = !!proofUrl && proofTotal === total && !!pickupIso && !submitting && !uploading && !menuChecking &&
    !menuError && restaurantOpen && items.every((item) => item.isAvailable);

  return (
    <div className="min-h-screen bg-background">
      <TopBar />
      <section className="container max-w-2xl py-8">
        <h1 className="font-display text-2xl font-bold text-navy">Review your order</h1>
        <p className="mt-1 text-sm text-muted-foreground">From <span className="font-medium text-forest">{vendorName}</span></p>

        <Card className="mt-6 divide-y">
          {items.map((item) => (
            <div key={item.id} className="flex items-center gap-3 p-4">
              <div className="flex-1 min-w-0">
                <p className="truncate font-medium text-navy">{item.name}</p>
                <p className="text-xs text-muted-foreground">Rs {item.price.toFixed(0)} each</p>
                {!item.isAvailable && (
                  <p className="mt-1 text-xs font-medium text-destructive">No longer available — remove to continue</p>
                )}
              </div>
              <div className="flex items-center gap-1 rounded-full border bg-background px-1 py-0.5">
                <Button onClick={() => cart.updateQty(item.id, item.quantity - 1)} size="icon" variant="ghost" className="h-7 w-7 rounded-full">
                  <Minus className="h-3.5 w-3.5" />
                </Button>
                <span className="w-5 text-center text-sm font-semibold">{item.quantity}</span>
                <Button onClick={() => cart.updateQty(item.id, item.quantity + 1)} disabled={item.quantity >= 99} size="icon" variant="ghost" className="h-7 w-7 rounded-full">
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </div>
              <p className="w-20 text-right font-bold text-forest">Rs {(item.price * item.quantity).toFixed(0)}</p>
              <Button onClick={() => cart.removeItem(item.id)} size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground hover:text-destructive">
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </Card>

        {menuChecking && (
          <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Checking current menu prices and availability…
          </p>
        )}
        {menuError && <p role="alert" className="mt-3 text-sm text-destructive">{menuError}</p>}
        {!menuChecking && !menuError && !restaurantOpen && (
          <p role="alert" className="mt-3 text-sm text-destructive">This restaurant is currently closed.</p>
        )}

        <Card className="mt-4 p-4">
          <Label htmlFor="pickup-time" className="flex items-center gap-1.5 text-sm font-semibold text-navy">
            <Clock className="h-4 w-4 text-forest" />
            Pickup time (Pakistan time)
          </Label>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Earliest slot is {CLIENT_MIN_LEAD_MIN} minutes from now. Slots refresh automatically.
          </p>
          <Select value={pickupIso} onValueChange={setPickupIso}>
            <SelectTrigger id="pickup-time" className="mt-3">
              <SelectValue placeholder="Select pickup time" />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {slots.map((s) => (
                <SelectItem key={s.toISOString()} value={s.toISOString()}>
                  {formatSlot(s)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Card>

        <div className="mt-4">
          <Textarea
            value={notes} onChange={(e) => setNotes(e.target.value.slice(0, 200))}
            placeholder="Special instructions (optional)"
            rows={2}
          />
        </div>

        <Card className="mt-6 space-y-2 p-4">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Subtotal</span>
            <span className="font-medium text-navy">Rs {subtotal.toFixed(0)}</span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Service fee</span>
            <span className="font-medium text-navy">Rs {SERVICE_FEE.toFixed(0)}</span>
          </div>
          <div className="mt-2 flex items-center justify-between border-t pt-3">
            <span className="text-sm font-semibold text-navy">Total</span>
            <span className="font-display text-2xl font-bold text-forest-dark">Rs {total.toFixed(0)}</span>
          </div>
        </Card>

        {/* Payment instructions + proof upload */}
        <Card className="mt-6 border-2 border-forest/30 bg-accent/40 p-4">
          <p className="text-sm font-semibold text-navy">Payment instructions</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Please transfer <span className="font-bold text-navy">Rs {total.toFixed(0)}</span> to:
          </p>
          <div className="mt-3 space-y-1.5 rounded-lg bg-background p-3 text-sm">
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Name</span>
              <span className="text-right font-semibold text-navy">{BANK_DETAILS.name}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Bank</span>
              <span className="text-right font-semibold text-navy">{BANK_DETAILS.bank}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Account</span>
              <button onClick={copyAccount} className="inline-flex items-center gap-1 font-mono text-sm font-bold text-forest hover:underline">
                {BANK_DETAILS.account} <Copy className="h-3 w-3" />
              </button>
            </div>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            Upload a screenshot of your payment receipt to confirm your order.
          </p>

          <div className="mt-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleProofSelect}
            />
            {!proofPreview ? (
              <Button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                variant="cta"
                size="lg"
                className="w-full"
              >
                {uploading ? (
                  <><Loader2 className="h-5 w-5 animate-spin" /> Uploading…</>
                ) : (
                  <><Upload className="h-5 w-5" /> Upload payment proof</>
                )}
              </Button>
            ) : (
              <div className="space-y-2">
                <div className="relative overflow-hidden rounded-lg border">
                  <img src={proofPreview} alt="Payment proof" className="max-h-64 w-full object-contain bg-muted" />
                  {proofUrl && proofTotal === total && (
                    <div className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-forest px-2 py-1 text-xs font-semibold text-primary-foreground shadow-elevated">
                      <CheckCircle2 className="h-3 w-3" /> Uploaded
                    </div>
                  )}
                </div>
                {proofUrl && proofTotal !== total && (
                  <p role="alert" className="text-xs text-destructive">
                    The total changed after this receipt was uploaded. Upload a new receipt for Rs {total.toFixed(0)}.
                  </p>
                )}
                <Button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  variant="outline"
                  size="sm"
                  className="w-full"
                >
                  {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Replace screenshot"}
                </Button>
              </div>
            )}
          </div>
        </Card>

        <Button onClick={placeOrder} disabled={!canConfirm} variant="cta" size="lg" className="mt-4 w-full">
          {submitting ? <Loader2 className="h-5 w-5 animate-spin" /> :
            !proofUrl || proofTotal !== total ? "Upload payment proof to confirm" : "Confirm pre-order"}
        </Button>
      </section>
    </div>
  );
};

export default Cart;
