import { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { studentSignupSchema } from "@/lib/studentSignup";
import { toast } from "sonner";
import { Utensils, GraduationCap, Store, Loader2, ShieldCheck } from "lucide-react";
import { z } from "zod";
import { passwordUpdateAttributes } from "@/lib/passwordUpdate";

type AccountType = "student" | "vendor";
type RecoveryStep = "request" | "verify" | "password";
type AuthTab = "login" | "signup";
type OtpFlow = "signup" | "recovery";

interface OtpAttemptState {
  count: number;
  lockedUntil: number;
}

const OTP_MAX_ATTEMPTS = 5;
const OTP_LOCKOUT_MS = 15 * 60 * 1000;
const emptyOtpAttemptState: OtpAttemptState = { count: 0, lockedUntil: 0 };

const otpAttemptStorageKey = (flow: OtpFlow, email: string) =>
  `haazir:otp-attempts:${flow}:${email.trim().toLowerCase()}`;

const readOtpAttemptState = (flow: OtpFlow, email: string, fallback: OtpAttemptState): OtpAttemptState => {
  try {
    const stored = localStorage.getItem(otpAttemptStorageKey(flow, email));
    if (!stored) return fallback;
    const parsed: unknown = JSON.parse(stored);
    if (
      typeof parsed !== "object"
      || parsed === null
      || !("count" in parsed)
      || !("lockedUntil" in parsed)
      || typeof parsed.count !== "number"
      || typeof parsed.lockedUntil !== "number"
    ) return fallback;
    if (parsed.lockedUntil > 0 && parsed.lockedUntil <= Date.now()) return emptyOtpAttemptState;
    return { count: parsed.count, lockedUntil: parsed.lockedUntil };
  } catch (error) {
    console.warn("Unable to read OTP attempt state:", error);
    return fallback;
  }
};

const storeOtpAttemptState = (flow: OtpFlow, email: string, state: OtpAttemptState) => {
  try {
    const key = otpAttemptStorageKey(flow, email);
    if (state.count === 0 && state.lockedUntil === 0) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(state));
  } catch (error) {
    console.warn("Unable to save OTP attempt state:", error);
  }
};

interface CampusOption {
  id: string;
  name: string;
  email_domain: string;
}

const vendorSignupSchema = z.object({
  email: z.string().trim().email("Enter a valid email").max(255),
  password: z.string().min(8, "Min 8 characters").max(72),
  fullName: z.string().trim().min(2, "Enter your name").max(80),
  contactNumber: z.string().trim().regex(/^\+?[0-9][0-9 ()-]{6,23}$/, "Enter a valid contact number"),
  university: z.string().min(1, "Select a university"),
  businessName: z.string().trim().min(2, "Enter your business name").max(100),
  businessDescription: z.string().trim().min(10, "Add a short business description").max(500),
  confirmPassword: z.string().min(1, "Confirm your password"),
}).refine((data) => data.password === data.confirmPassword, {
  message: "Passwords do not match",
  path: ["confirmPassword"],
});

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email").max(255),
  password: z.string().min(1, "Password required").max(72),
});

const duplicateEmailErrorMessage = "An account with this email already exists. Please log in or use another email address.";
const isDuplicateEmailError = (error: unknown) => {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { code?: unknown; message?: unknown };
  if (
    typeof candidate.code === "string"
    && ["email_exists", "user_already_exists", "email_already_exists"].includes(candidate.code.toLowerCase())
  ) return true;
  if (typeof candidate.message !== "string") return false;
  if (
    /\b(?:email|users_email)[\w$]*\b/i.test(candidate.message)
    && /\b(?:duplicate|unique)\b/i.test(candidate.message)
  ) return true;
  return /\b(?:email|user)\b.{0,80}\b(?:already|exists|registered|taken|duplicate)\b|\b(?:already|exists|registered|taken|duplicate)\b.{0,80}\b(?:email|user)\b/i
    .test(candidate.message);
};

const recoveryEmailSchema = z.object({
  email: z.string().trim().email("Enter a valid email").max(255),
});

const recoveryOtpSchema = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code");
const signupOtpSchema = recoveryOtpSchema;
const newPasswordSchema = z.string().min(8, "Min 8 characters").max(72);

const Auth = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [campuses, setCampuses] = useState<CampusOption[]>([]);

  // Login form
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  // Signup form
  const [accountType, setAccountType] = useState<AccountType>("student");
  const [authTab, setAuthTab] = useState<AuthTab>("login");
  const [signupUniversity, setSignupUniversity] = useState("");
  const [vendorUniversity, setVendorUniversity] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [studentId, setStudentId] = useState("");
  const [contactNumber, setContactNumber] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [businessDescription, setBusinessDescription] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [signupOtpPending, setSignupOtpPending] = useState(false);
  const [signupEmailToVerify, setSignupEmailToVerify] = useState("");
  const [signupOtp, setSignupOtp] = useState("");
  const [signupOtpAttempts, setSignupOtpAttempts] = useState<OtpAttemptState>(emptyOtpAttemptState);
  const [showPasswordRecovery, setShowPasswordRecovery] = useState(false);
  const [recoveryStep, setRecoveryStep] = useState<RecoveryStep>("request");
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [recoveryOtp, setRecoveryOtp] = useState("");
  const [recoveryOtpAttempts, setRecoveryOtpAttempts] = useState<OtpAttemptState>(emptyOtpAttemptState);
  const [newPassword, setNewPassword] = useState("");
  const [otpClock, setOtpClock] = useState(() => Date.now());
  const signupOtpLocked = signupOtpAttempts.lockedUntil > otpClock;
  const recoveryOtpLocked = recoveryOtpAttempts.lockedUntil > otpClock;

  useEffect(() => {
    const lockDeadlines = [signupOtpAttempts.lockedUntil, recoveryOtpAttempts.lockedUntil]
      .filter((deadline) => deadline > otpClock);
    if (lockDeadlines.length === 0) return;
    const timeout = window.setTimeout(
      () => setOtpClock(Date.now()),
      Math.max(0, Math.min(...lockDeadlines) - Date.now()),
    );
    return () => window.clearTimeout(timeout);
  }, [otpClock, recoveryOtpAttempts.lockedUntil, signupOtpAttempts.lockedUntil]);

  useEffect(() => {
    let active = true;
    const loadCampuses = async () => {
      const { data, error } = await supabase
        .from("campus_directory")
        .select("id,name,email_domain")
        .order("name");
      if (!active) return;
      if (error) {
        toast.error(`Unable to load campuses: ${error.message}`);
        return;
      }
      setCampuses(data ?? []);
    };
    void loadCampuses();
    return () => { active = false; };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = loginSchema.safeParse({ email: loginEmail, password: loginPassword });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0].message);
      return;
    }
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: parsed.data.email,
        password: parsed.data.password,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success("Welcome back!");
      navigate("/");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to sign in.");
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();

    let parsedEmail: string;
    let parsedPassword: string;
    let parsedName: string;
    let parsedStudentId: string | undefined;
    let parsedVendor: {
      contactNumber: string;
      university: string;
      businessName: string;
      businessDescription: string;
    } | undefined;
    if (accountType === "student") {
      const parsed = studentSignupSchema.safeParse({
        email,
        fullName: name,
        studentId,
        password,
        confirmPassword,
      });
      if (!parsed.success) {
        toast.error(parsed.error.issues[0].message);
        return;
      }
      const selectedCampus = campuses.find((campus) => campus.id === signupUniversity);
      if (!selectedCampus) {
        toast.error("Select your university");
        return;
      }
      if (parsed.data.email.split("@")[1]?.toLowerCase() !== selectedCampus.email_domain.toLowerCase()) {
        toast.error(`Use your @${selectedCampus.email_domain} student email`);
        return;
      }
      parsedEmail = parsed.data.email;
      parsedPassword = parsed.data.password;
      parsedName = parsed.data.fullName;
      parsedStudentId = parsed.data.studentId;
    } else {
      const parsed = vendorSignupSchema.safeParse({
        email,
        password,
        fullName: name,
        contactNumber,
        university: vendorUniversity,
        businessName,
        businessDescription,
        confirmPassword,
      });
      if (!parsed.success) {
        toast.error(parsed.error.issues[0].message);
        return;
      }
      if (!campuses.some((campus) => campus.id === parsed.data.university)) {
        toast.error("Select a supported campus");
        return;
      }
      parsedEmail = parsed.data.email;
      parsedPassword = parsed.data.password;
      parsedName = parsed.data.fullName;
      parsedVendor = {
        contactNumber: parsed.data.contactNumber,
        university: parsed.data.university,
        businessName: parsed.data.businessName,
        businessDescription: parsed.data.businessDescription,
      };
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: parsedEmail,
        password: parsedPassword,
        options: {
          data: {
            full_name: parsedName,
            account_type: accountType,
            ...(accountType === "student" && signupUniversity
              ? { university: signupUniversity, student_id: parsedStudentId }
              : {}),
            ...(parsedVendor ? {
              vendor_university: parsedVendor.university,
              vendor_contact_number: parsedVendor.contactNumber,
              vendor_business_name: parsedVendor.businessName,
              vendor_business_description: parsedVendor.businessDescription,
            } : {}),
          },
        },
      });
      if (error) {
        if (isDuplicateEmailError(error)) {
          setLoginEmail(parsedEmail);
          setAuthTab("login");
          toast.error(duplicateEmailErrorMessage);
          return;
        }
        toast.error(error.message);
        return;
      }
      if (data.session) {
        const { error: signOutError } = await supabase.auth.signOut();
        if (signOutError) {
          toast.error(`Email confirmation is disabled, and we couldn't close the unexpected session: ${signOutError.message}`);
          return;
        }
        toast.error("Email confirmation is disabled for this project. Enable email confirmations in Supabase Auth settings to require the verification code.");
        return;
      }
      setSignupEmailToVerify(parsedEmail);
      setSignupOtp("");
      setSignupOtpAttempts(readOtpAttemptState("signup", parsedEmail, emptyOtpAttemptState));
      setSignupOtpPending(true);
      toast.success("Check your email for a verification code.");
    } catch (error) {
      toast.error(isDuplicateEmailError(error)
        ? duplicateEmailErrorMessage
        : error instanceof Error ? error.message : "Unable to create your account.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifySignupOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const attempts = readOtpAttemptState("signup", signupEmailToVerify, signupOtpAttempts);
    if (attempts.lockedUntil > Date.now()) {
      setSignupOtpAttempts(attempts);
      toast.error("Too many incorrect verification codes. Please wait 15 minutes before trying again.");
      return;
    }
    const parsed = signupOtpSchema.safeParse(signupOtp);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0].message);
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.verifyOtp({
        email: signupEmailToVerify,
        token: parsed.data,
        type: "signup",
      });
      if (error) {
        const count = attempts.count + 1;
        const nextAttempts = {
          count,
          lockedUntil: count >= OTP_MAX_ATTEMPTS ? Date.now() + OTP_LOCKOUT_MS : 0,
        };
        storeOtpAttemptState("signup", signupEmailToVerify, nextAttempts);
        setSignupOtpAttempts(nextAttempts);
        setOtpClock(Date.now());
        toast.error(count >= OTP_MAX_ATTEMPTS
          ? "Too many incorrect verification codes. Please wait 15 minutes before trying again."
          : `That verification code is incorrect. ${OTP_MAX_ATTEMPTS - count} attempts remaining.`);
        return;
      }
      storeOtpAttemptState("signup", signupEmailToVerify, emptyOtpAttemptState);
      setSignupOtpAttempts(emptyOtpAttemptState);
      setSignupOtpPending(false);
      setSignupOtp("");
      toast.success("Email verified successfully.");
      if (accountType === "vendor") {
        navigate("/vendor-application");
      } else {
        navigate("/");
      }
    } catch {
      toast.error("Unable to verify your email. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleResendSignupOtp = async () => {
    setLoading(true);
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: signupEmailToVerify,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success("A new verification code has been sent.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to resend the verification code.");
    } finally {
      setLoading(false);
    }
  };

  const handleRequestRecoveryOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = recoveryEmailSchema.safeParse({ email: recoveryEmail });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0].message);
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
        redirectTo: `${window.location.origin}/reset-password?mode=recovery`,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      setRecoveryEmail(parsed.data.email);
      setRecoveryOtpAttempts(readOtpAttemptState("recovery", parsed.data.email, emptyOtpAttemptState));
      setRecoveryStep("verify");
      toast.success("If an account exists for that email, check your inbox for a recovery code or reset link.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to request a recovery code.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyRecoveryOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const attempts = readOtpAttemptState("recovery", recoveryEmail, recoveryOtpAttempts);
    if (attempts.lockedUntil > Date.now()) {
      setRecoveryOtpAttempts(attempts);
      toast.error("Too many incorrect recovery codes. Please wait 15 minutes before trying again.");
      return;
    }
    const parsed = recoveryOtpSchema.safeParse(recoveryOtp);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0].message);
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.verifyOtp({
        email: recoveryEmail,
        token: parsed.data,
        type: "recovery",
      });
      if (error) {
        const count = attempts.count + 1;
        const nextAttempts = {
          count,
          lockedUntil: count >= OTP_MAX_ATTEMPTS ? Date.now() + OTP_LOCKOUT_MS : 0,
        };
        storeOtpAttemptState("recovery", recoveryEmail, nextAttempts);
        setRecoveryOtpAttempts(nextAttempts);
        setOtpClock(Date.now());
        toast.error(count >= OTP_MAX_ATTEMPTS
          ? "Too many incorrect recovery codes. Please wait 15 minutes before trying again."
          : `That recovery code is incorrect. ${OTP_MAX_ATTEMPTS - count} attempts remaining.`);
        return;
      }
      storeOtpAttemptState("recovery", recoveryEmail, emptyOtpAttemptState);
      setRecoveryOtpAttempts(emptyOtpAttemptState);
      setRecoveryStep("password");
      toast.success("Email verified. Choose a new password.");
    } catch {
      toast.error("Unable to verify the recovery code. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = newPasswordSchema.safeParse(newPassword);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0].message);
      return;
    }

    setLoading(true);
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) {
        toast.error(userError?.message ?? "The recovery session is no longer available. Request a new recovery code.");
        return;
      }

      const { error } = await supabase.auth.updateUser(passwordUpdateAttributes(parsed.data, user));
      if (error) {
        toast.error(error.message);
        return;
      }
      setLoginEmail(recoveryEmail);
      setLoginPassword("");
      setRecoveryOtp("");
      setNewPassword("");
      setRecoveryStep("request");
      setShowPasswordRecovery(false);
      toast.success("Password updated successfully.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to update your password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-hero">
      <div className="container flex min-h-screen flex-col items-center justify-center py-12">
        <Link to="/" className="mb-8 flex items-center gap-3 text-primary-foreground">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-forest shadow-cta">
            <Utensils className="h-6 w-6" />
          </div>
          <div>
            <div className="font-display text-3xl font-bold">Haazir</div>
            <div className="text-xs uppercase tracking-[0.2em] text-primary-foreground/70">IBA Campus Pre-order</div>
          </div>
        </Link>

        <div className="w-full max-w-md rounded-2xl bg-card p-6 shadow-elevated sm:p-8">
          {showPasswordRecovery ? (
            <div className="space-y-5">
              <div>
                <h2 className="font-display text-xl font-semibold">
                  {recoveryStep === "request"
                    ? "Reset your password"
                    : recoveryStep === "verify"
                      ? "Enter your recovery code"
                      : "Choose a new password"}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {recoveryStep === "request"
                    ? "We'll email you password reset instructions."
                    : recoveryStep === "verify"
                      ? `Enter the 6-digit code sent to ${recoveryEmail}, or open the reset link in that email.`
                      : "Your email is verified. Set a new password for your account."}
                </p>
              </div>

              {recoveryStep === "request" ? (
                <form onSubmit={handleRequestRecoveryOtp} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="recovery-email">Email</Label>
                    <Input
                      id="recovery-email"
                      type="email"
                      autoComplete="email"
                      value={recoveryEmail}
                      onChange={(e) => setRecoveryEmail(e.target.value)}
                    />
                  </div>
                  <Button type="submit" variant="cta" size="lg" className="w-full" disabled={loading}>
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send reset instructions"}
                  </Button>
                </form>
              ) : recoveryStep === "verify" ? (
                <form onSubmit={handleVerifyRecoveryOtp} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="recovery-otp">6-digit code</Label>
                    <Input
                      id="recovery-otp"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={recoveryOtp}
                      onChange={(e) => setRecoveryOtp(e.target.value)}
                      disabled={recoveryOtpLocked}
                    />
                  </div>
                  {recoveryOtpLocked && (
                    <p role="alert" className="text-sm text-destructive">
                      Too many incorrect recovery codes. Please wait 15 minutes before trying again.
                    </p>
                  )}
                  <Button type="submit" variant="cta" size="lg" className="w-full" disabled={loading || recoveryOtpLocked}>
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Verify code"}
                  </Button>
                  <Button
                    type="button"
                    variant="link"
                    className="w-full"
                    disabled={loading || recoveryOtpLocked}
                    onClick={() => setRecoveryStep("request")}
                  >
                    Resend code or use another email
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleUpdatePassword} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="new-password">New password</Label>
                    <Input
                      id="new-password"
                      type="password"
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                  </div>
                  <Button type="submit" variant="cta" size="lg" className="w-full" disabled={loading}>
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Update password"}
                  </Button>
                </form>
              )}

              <Button
                type="button"
                variant="link"
                className="w-full"
                disabled={loading}
                onClick={() => {
                  setShowPasswordRecovery(false);
                  setRecoveryStep("request");
                  setRecoveryOtp("");
                  setNewPassword("");
                }}
              >
                Back to sign in
              </Button>
            </div>
          ) : (
            <Tabs value={authTab} onValueChange={(value) => setAuthTab(value as AuthTab)} className="w-full">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="login">Sign in</TabsTrigger>
                <TabsTrigger value="signup">Create account</TabsTrigger>
              </TabsList>

              <TabsContent value="login" className="mt-6">
                <form onSubmit={handleLogin} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="login-email">Email</Label>
                    <Input
                      id="login-email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="login-pw">Password</Label>
                    <Input
                      id="login-pw"
                      type="password"
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="link"
                      className="h-auto p-0"
                      onClick={() => {
                        setRecoveryEmail(loginEmail);
                        setRecoveryStep("request");
                        setShowPasswordRecovery(true);
                      }}
                    >
                      Forgot password?
                    </Button>
                  </div>
                  <Button type="submit" variant="cta" size="lg" className="w-full" disabled={loading}>
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Sign in"}
                  </Button>
                  <p className="text-center text-xs text-muted-foreground">
                    Sign in with your account and Haazir will open the right workspace.
                  </p>
                </form>
              </TabsContent>

              <TabsContent value="signup" className="mt-6 space-y-4">
                {signupOtpPending ? (
                  <div className="space-y-4">
                    <div>
                      <h2 className="font-display text-xl font-semibold">Verify your email</h2>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Enter the 6-digit code sent to {signupEmailToVerify}.
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Check your spam folder if it is missing. Supabase's default email service only
                        delivers to project team addresses; configure custom SMTP to send codes to students.
                      </p>
                      {signupOtpLocked && (
                        <p role="alert" className="text-sm text-destructive">
                          Too many incorrect verification codes. Please wait 15 minutes before trying again.
                        </p>
                      )}
                    </div>
                    <form onSubmit={handleVerifySignupOtp} className="space-y-4">
                      <div className="space-y-2">
                        <Label htmlFor="signup-otp">Email verification code</Label>
                        <Input
                          id="signup-otp"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          value={signupOtp}
                          onChange={(e) => setSignupOtp(e.target.value)}
                          disabled={signupOtpLocked}
                        />
                      </div>
                      <Button type="submit" variant="cta" size="lg" className="w-full" disabled={loading || signupOtpLocked}>
                        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Verify email"}
                      </Button>
                    </form>
                    <Button
                      type="button"
                      variant="link"
                      className="w-full"
                      disabled={loading || signupOtpLocked}
                      onClick={handleResendSignupOtp}
                    >
                      Resend verification code
                    </Button>
                    <Button
                      type="button"
                      variant="link"
                      className="w-full"
                      disabled={loading}
                      onClick={() => {
                        setSignupOtpPending(false);
                        setSignupOtp("");
                      }}
                    >
                      Back to signup
                    </Button>
                  </div>
                ) : (
                  <>
                <RadioGroup
                  value={accountType}
                  onValueChange={(value) => setAccountType(value as AccountType)}
                  className="grid grid-cols-2 gap-2"
                >
                  <Label
                    htmlFor="acc-student"
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm transition-colors ${
                      accountType === "student" ? "border-forest bg-accent" : "border-border"
                    }`}
                  >
                    <RadioGroupItem id="acc-student" value="student" className="sr-only" />
                    <GraduationCap className="h-4 w-4 text-forest" />
                    <span className="font-medium">Student</span>
                  </Label>
                  <Label
                    htmlFor="acc-vendor"
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm transition-colors ${
                      accountType === "vendor" ? "border-forest bg-accent" : "border-border"
                    }`}
                  >
                    <RadioGroupItem id="acc-vendor" value="vendor" className="sr-only" />
                    <ShieldCheck className="h-4 w-4 text-forest" />
                    <span className="font-medium">Vendor</span>
                  </Label>
                </RadioGroup>

                {accountType === "student" ? (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="signup-university">University</Label>
                      <Select
                        value={signupUniversity}
                        onValueChange={setSignupUniversity}
                      >
                        <SelectTrigger id="signup-university">
                          <SelectValue placeholder="Select your university" />
                        </SelectTrigger>
                        <SelectContent>
                          {campuses.map((campus) => (
                            <SelectItem key={campus.id} value={campus.id}>
                              {campus.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-start gap-3 rounded-lg border border-forest/20 bg-accent p-3 text-xs text-accent-foreground">
                      <GraduationCap className="mt-0.5 h-4 w-4 shrink-0 text-forest" />
                      <p>
                        Use your selected university's student email:
                        {" "}<span className="font-semibold">
                          {campuses.find((campus) => campus.id === signupUniversity)
                            ? `@${campuses.find((campus) => campus.id === signupUniversity)?.email_domain}`
                            : "your campus email domain"}
                        </span>.
                      </p>
                    </div>
                  </>
                ) : (
                  <div className="flex items-start gap-3 rounded-lg border border-forest/20 bg-accent p-3 text-xs text-accent-foreground">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-forest" />
                    <p>Verify your email, then submit your business details for university review. You will not receive vendor access unless a campus admin approves the application. If you already have a student account, sign in with it and apply as a vendor to keep both roles on one account.</p>
                  </div>
                )}

                <form onSubmit={handleSignup} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="su-name">Full name</Label>
                    <Input id="su-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ali Khan" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="su-email">{accountType === "student" ? "Student email" : "Email"}</Label>
                    <Input
                      id="su-email"
                      type="email"
                      autoComplete="email"
                      placeholder={
                        accountType === "student" && signupUniversity
                          ? `student@${campuses.find((campus) => campus.id === signupUniversity)?.email_domain ?? ""}`
                          : accountType === "student"
                            ? "Select your university first"
                            : "you@example.com"
                      }
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                  {accountType === "student" && (
                    <div className="space-y-2">
                      <Label htmlFor="su-student-id">Student ID</Label>
                      <Input
                        id="su-student-id"
                        autoComplete="off"
                        value={studentId}
                        onChange={(e) => setStudentId(e.target.value)}
                        placeholder="Your university student ID"
                      />
                    </div>
                  )}
                  {accountType === "vendor" && (
                    <>
                      <div className="space-y-2">
                        <Label htmlFor="vendor-university-signup">University</Label>
                        <Select
                          value={vendorUniversity}
                          onValueChange={setVendorUniversity}
                        >
                          <SelectTrigger id="vendor-university-signup">
                            <SelectValue placeholder="Select the university" />
                          </SelectTrigger>
                          <SelectContent>
                            {campuses.map((campus) => (
                              <SelectItem key={campus.id} value={campus.id}>{campus.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="vendor-business-name-signup">Business name</Label>
                        <Input
                          id="vendor-business-name-signup"
                          value={businessName}
                          onChange={(event) => setBusinessName(event.target.value)}
                          maxLength={100}
                          placeholder="Your restaurant or business name"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="vendor-contact-signup">Contact number</Label>
                        <Input
                          id="vendor-contact-signup"
                          type="tel"
                          autoComplete="tel"
                          value={contactNumber}
                          onChange={(event) => setContactNumber(event.target.value)}
                          maxLength={25}
                          placeholder="+92 300 1234567"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="vendor-description-signup">Short business description</Label>
                        <Textarea
                          id="vendor-description-signup"
                          value={businessDescription}
                          onChange={(event) => setBusinessDescription(event.target.value)}
                          maxLength={500}
                          placeholder="Briefly describe your business"
                        />
                      </div>
                    </>
                  )}
                  <div className="space-y-2">
                    <Label htmlFor="su-pw">Password</Label>
                    <Input id="su-pw" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="su-confirm-pw">Confirm password</Label>
                    <Input
                      id="su-confirm-pw"
                      type="password"
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                    />
                  </div>
                  <Button type="submit" variant="cta" size="lg" className="w-full" disabled={loading}>
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : accountType === "student" ? "Create student account" : "Create vendor account"}
                  </Button>
                </form>
                  </>
                )}
              </TabsContent>
            </Tabs>
          )}

          <div className="mt-6 flex items-center gap-2 text-[11px] text-muted-foreground">
            <Store className="h-3.5 w-3.5" />
            <span>University admins are invite-only; platform admins are provisioned by backend operators.</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Auth;
