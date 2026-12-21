import { useState } from 'react';
import { GoogleLogin } from '@react-oauth/google';
import { jwtDecode } from 'jwt-decode';
import { ArrowLeft, ArrowRight, Eye, EyeOff, LockKeyhole, Mail, UserRound } from 'lucide-react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { accountApi } from '../api/account';
import { Button, TextField } from '../components/ui';
import PhoneField from '../components/PhoneField';
import { useApp } from '../contexts/AppContext';
import { internationalPhone } from '../utils/phone';
import { forgetReferralCode, initialAccountType, initialReferralCode, withReferralCode } from '../utils/referral';

const sessionStore = () => { try { return window.sessionStorage; } catch { return undefined; } };
export default function Auth({ mode = 'login' }) {
  const { country, signIn, notify } = useApp(); const navigate = useNavigate(); const location = useLocation(); const [params] = useSearchParams();
  const [accountType, setAccountType] = useState(() => initialAccountType(params));
  const [referralCode, setReferralCode] = useState(() => initialReferralCode(params, sessionStore()));
  const [values, setValues] = useState({ firstName: '', lastName: '', email: '', phoneNumber: '', password: '' });
  const [phoneCountry, setPhoneCountry] = useState(country.code);
  const [showPassword, setShowPassword] = useState(false); const [loading, setLoading] = useState(false); const [error, setError] = useState('');
  const googleEnabled = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID || import.meta.env.VITE_GOOGLE_LOGIN);
  const change = event => setValues(current => ({ ...current, [event.target.name]: event.target.value }));
  const submit = async event => { event.preventDefault(); setError(''); const phoneNumber = mode === 'register' ? internationalPhone(values.phoneNumber, phoneCountry) : null; if (mode === 'register' && !phoneNumber) { setError('Enter a valid phone number for the selected country.'); return; } setLoading(true); try { if (mode === 'login') { const data = await accountApi.login(values.email, values.password); if (!data?.token) throw new Error('The sign in response did not include a token.'); signIn(data); notify('Welcome back to KuduMart.', 'success'); navigate(location.state?.from || '/account'); } else { await accountApi.register(withReferralCode({ ...values, phoneNumber }, accountType, referralCode), accountType); forgetReferralCode(sessionStore()); notify('Account created. Check your email for the verification code or link.', 'success'); navigate(`/verify-email?email=${encodeURIComponent(values.email)}`, { state: { accountType } }); } } catch (error) { setError(error.message); } finally { setLoading(false); } };
  const googleSuccess = async response => {
    setError(''); setLoading(true);
    try {
      if (!response?.credential) throw new Error('Google did not return a sign-in credential.');
      const profile = jwtDecode(response.credential);
      const googleType = mode === 'register' ? accountType : 'Customer';
      const data = await accountApi.googleAuth(withReferralCode({ firstName: profile.given_name, lastName: profile.family_name || profile.given_name, email: profile.email, providerId: profile.sub, accountType: googleType }, googleType, mode === 'register' ? referralCode : ''));
      if (mode === 'register') forgetReferralCode(sessionStore());
      if (!data?.token) throw new Error('The Google sign-in response did not include a token.');
      signIn(data); notify(mode === 'register' ? 'Your KuduMart account is ready.' : 'Welcome back to KuduMart.', 'success');
      navigate(location.state?.from || (data.accountType === 'Vendor' ? '/account' : '/account'), { replace: true });
    } catch (reason) { setError(reason.message || 'Google sign-in could not be completed.'); }
    finally { setLoading(false); }
  };
  return <div className="auth-page"><div className="auth-panel"><Link to="/" className="back-link"><ArrowLeft size={16}/> Back to KuduMart</Link><div className="auth-panel__inner"><div className="auth-icon">{mode === 'login' ? <LockKeyhole size={23}/> : <UserRound size={23}/>}</div><div className="eyebrow">YOUR KUDUMART ACCOUNT</div><h1>{mode === 'login' ? 'Welcome back.' : 'Let’s get started.'}</h1><p>{mode === 'login' ? 'Sign in to continue discovering your next great find.' : 'Create your account and open up a world of possibility.'}</p>{mode === 'register' && <div className="segmented" role="group" aria-label="Account type"><button className={accountType === 'Customer' ? 'active' : ''} onClick={() => setAccountType('Customer')} type="button">I’m shopping</button><button className={accountType === 'Vendor' ? 'active' : ''} onClick={() => setAccountType('Vendor')} type="button">I’m selling</button></div>}<form onSubmit={submit} className="auth-form">{mode === 'register' && <div className="form-row"><TextField label="First name" name="firstName" value={values.firstName} onChange={change} required/><TextField label="Last name" name="lastName" value={values.lastName} onChange={change} required/></div>}<TextField label="Email address" name="email" type="email" placeholder="you@example.com" value={values.email} onChange={change} required/>{mode === 'register' && <PhoneField countryCode={phoneCountry} onCountryChange={code => { setPhoneCountry(code); setValues(current => ({ ...current, phoneNumber: '' })); }} value={values.phoneNumber} onChange={phoneNumber => setValues(current => ({ ...current, phoneNumber }))}/>}{mode === 'register' && accountType === 'Vendor' && <TextField label="Referral code (optional)" name="referralCode" placeholder="e.g. REP-1042" value={referralCode} onChange={event => setReferralCode(event.target.value.toUpperCase())} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={30} hint="Signed up by a KuduMart rep? Enter their code so they’re credited."/>}<div className="password-wrap"><TextField label="Password" name="password" type={showPassword ? 'text' : 'password'} placeholder="Enter your password" value={values.password} onChange={change} minLength={6} required/><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={18}/> : <Eye size={18}/>}</button></div>{mode === 'login' && <div className="auth-form__assist"><Link to="/forgot-password">Forgot password?</Link></div>}{error && <div className="form-alert" role="alert">{error}</div>}<Button type="submit" icon={ArrowRight} loading={loading} className="auth-submit">{mode === 'login' ? 'Sign in' : 'Create account'}</Button></form>{googleEnabled && <><div className="auth-divider"><span>or continue with</span></div><div className="google-signin"><GoogleLogin onSuccess={googleSuccess} onError={() => setError('Google sign-in was cancelled or could not be completed.')} text={mode === 'login' ? 'signin_with' : 'signup_with'} shape="rectangular" size="large" width="400"/></div></>}<div className="auth-switch">{mode === 'login' ? <>New to KuduMart? <Link to="/register">Create an account</Link></> : <>Already have an account? <Link to="/login">Sign in</Link></>}</div></div></div><div className="auth-art"><div className="auth-art__badge">A BETTER WAY TO DISCOVER</div><div className="auth-art__orb"/><h2>All the things<br/>you love. <em>One place.</em></h2><p>Great finds, trusted connections, and new possibilities are waiting for you.</p><div className="auth-art__card"><span>✳</span> Find something wonderful today.</div></div></div>;
}
