import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, BellRing, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { TopBar } from "@/components/TopBar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { formatPickupTime } from "@/lib/pickupTime";
import type { Json } from "@/integrations/supabase/types";

interface NotificationRow {
  id: string;
  order_id: string;
  type: string;
  title: string;
  message: string;
  data: Json;
  read_at: string | null;
  created_at: string;
}

const getPickupTime = (data: Json) => {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const pickupTime = data.pickup_time;
  return typeof pickupTime === "string" ? pickupTime : null;
};

const Notifications = () => {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [markingReadId, setMarkingReadId] = useState<string | null>(null);

  const loadNotifications = useCallback(async () => {
    if (!user) return;
    try {
      const { data, error } = await supabase
        .from("notifications")
        .select("id,order_id,type,title,message,data,read_at,created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });

      if (error) throw error;
      setLoadError(null);
      setNotifications(data ?? []);
    } catch (error) {
      console.error("Unable to load customer notifications:", error);
      setLoadError("Your notifications could not be loaded. Please refresh and try again.");
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setNotifications([]);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void loadNotifications().finally(() => {
      if (active) setLoading(false);
    });

    const channel = supabase
      .channel(`notifications-${user.id}`)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "notifications",
        filter: `user_id=eq.${user.id}`,
      }, () => {
        if (active) void loadNotifications();
      })
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [loadNotifications, user]);

  const markAsRead = async (notification: NotificationRow) => {
    if (!user) return;
    setMarkingReadId(notification.id);
    const readAt = new Date().toISOString();
    try {
      const { error } = await supabase
        .from("notifications")
        .update({ read_at: readAt })
        .eq("id", notification.id)
        .eq("user_id", user.id)
        .is("read_at", null);

      if (error) throw error;
      setNotifications((current) => current.map((item) => (
        item.id === notification.id ? { ...item, read_at: readAt } : item
      )));
    } catch (error) {
      console.error("Unable to mark notification as read:", error);
      toast.error("Could not mark this notification as read. Please try again.");
    } finally {
      setMarkingReadId(null);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <TopBar />
      <section className="container max-w-2xl py-8">
        <h1 className="font-display text-2xl font-bold text-navy">Notifications</h1>
        <p className="text-sm text-muted-foreground">Updates about your orders stay here so you can check them anytime.</p>

        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-forest" /></div>
        ) : loadError ? (
          <Card role="alert" className="mt-6 p-8 text-center text-sm text-destructive">{loadError}</Card>
        ) : notifications.length === 0 ? (
          <Card className="mt-6 flex flex-col items-center p-10 text-center">
            <Bell className="h-8 w-8 text-muted-foreground" />
            <p className="mt-3 text-sm text-muted-foreground">You have no notifications yet.</p>
          </Card>
        ) : (
          <div className="mt-6 space-y-3">
            {notifications.map((notification) => {
              const pickupTime = getPickupTime(notification.data);
              const message = notification.message.replace(/\.\s*Pickup:\s*.*$/i, "");
              return (
              <Card key={notification.id} className={`p-4 ${notification.read_at ? "" : "border-forest/40 bg-forest/5"}`}>
                <div className="flex items-start gap-3">
                  {notification.read_at
                    ? <Bell className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    : <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-forest" />}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold text-navy">{notification.title}</h2>
                      {!notification.read_at && <Badge className="border-0 bg-forest text-primary-foreground">New</Badge>}
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{message}</p>
                    {pickupTime && (
                      <p className="mt-1 text-sm text-muted-foreground">
                        Pickup at {formatPickupTime(pickupTime)} (Pakistan time)
                      </p>
                    )}
                    <p className="mt-2 text-xs text-muted-foreground">{new Date(notification.created_at).toLocaleString()}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button asChild size="sm" variant="outline">
                        <Link to={`/order/${notification.order_id}`}>View order</Link>
                      </Button>
                      {!notification.read_at && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={markingReadId === notification.id}
                          onClick={() => void markAsRead(notification)}
                        >
                          {markingReadId === notification.id ? <Loader2 className="h-4 w-4 animate-spin" /> : "Mark as read"}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </Card>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

export default Notifications;
