'use client';

import React, { useState } from 'react';
import { Mail, CheckCircle, AlertCircle, Loader } from 'lucide-react';
import { displayFont } from './landing/fonts';

export default function SubscribeToNewsletter() {
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState('idle'); // idle, success, error
  const [message, setMessage] = useState('');

  const validateEmail = (email) => {
    const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return regex.test(email);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    // Validation
    if (!email.trim()) {
      setStatus('error');
      setMessage('Please enter your email address');
      return;
    }

    if (!validateEmail(email)) {
      setStatus('error');
      setMessage('Please enter a valid email address');
      return;
    }

    setIsLoading(true);
    setStatus('idle');
    setMessage('');

    try {
      const response = await fetch('/api/newsletter?action=subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: email.trim(),
          firstName: firstName.trim() || 'Subscriber',
          lastName: lastName.trim() || '',
        }),
      });

      const data = await response.json();

      if (response.ok || data.success) {
        setStatus('success');
        setMessage('Successfully subscribed! Check your email for confirmation.');
        setEmail('');
        setFirstName('');
        setLastName('');
        
        // Reset after 5 seconds
        setTimeout(() => {
          setStatus('idle');
          setMessage('');
        }, 5000);
      } else {
        setStatus('error');
        setMessage(data.message || 'Failed to subscribe. Please try again.');
      }
    } catch (error) {
      setStatus('error');
      setMessage('Connection error. Please try again later.');
      console.error('Subscribe error:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const inputClass =
    'w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-kc-ink placeholder-slate-400 transition focus:border-transparent focus:outline-none focus:ring-2 focus:ring-kc-navy disabled:cursor-not-allowed disabled:bg-slate-50';

  return (
    <section className={`${displayFont.variable} w-full bg-kc-cream px-4 py-16 sm:px-6 sm:py-20 lg:px-8`}>
      <div className="mx-auto grid max-w-6xl items-center gap-10 rounded-[2rem] bg-white p-6 shadow-xl shadow-kc-navy/5 ring-1 ring-slate-100 sm:p-10 lg:grid-cols-2 lg:gap-14 lg:p-12">
        {/* Left: content */}
        <div>
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-kc-sun/20 text-amber-700">
            <Mail className="h-6 w-6" aria-hidden="true" />
          </span>
          <h2 className="mt-5 font-display text-3xl font-semibold leading-tight text-kc-ink sm:text-4xl">
            Stay in the loop
          </h2>
          <p className="mt-3 text-slate-600">
            Classroom ideas, parenting tips and KiddiesCheck news, delivered to your inbox now and then.
          </p>
          <ul className="mt-6 space-y-3 text-sm">
            {[
              ['Ideas for the classroom', 'Practical tips from educators, for educators'],
              ['New features first', 'Hear about updates before anyone else'],
              ['No spam, ever', 'Unsubscribe any time with one click'],
            ].map(([title, text]) => (
              <li key={title} className="flex items-start gap-3">
                <CheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-kc-leaf" aria-hidden="true" />
                <span>
                  <span className="block font-semibold text-kc-ink">{title}</span>
                  <span className="text-slate-500">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Right: form */}
        <form onSubmit={handleSubmit} className="space-y-4 rounded-3xl bg-kc-cream/70 p-5 sm:p-7" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="firstName" className="mb-1.5 block text-sm font-medium text-slate-700">
                First name <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <input type="text" id="firstName" value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="Ada" disabled={isLoading} className={inputClass} />
            </div>
            <div>
              <label htmlFor="lastName" className="mb-1.5 block text-sm font-medium text-slate-700">
                Last name <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <input type="text" id="lastName" value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Okafor" disabled={isLoading} className={inputClass} />
            </div>
          </div>
          <div>
            <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-700">
              Email address
            </label>
            <input type="email" id="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@school.com" disabled={isLoading} required className={inputClass} />
          </div>

          {status === 'success' && (
            <div className="flex items-start gap-3 rounded-xl border border-green-200 bg-green-50 p-3" role="status">
              <CheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-green-600" aria-hidden="true" />
              <p className="text-sm font-medium text-green-800">{message}</p>
            </div>
          )}
          {status === 'error' && (
            <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-3" role="alert">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
              <p className="text-sm font-medium text-red-800">{message}</p>
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading || status === 'success'}
            className="group flex w-full items-center justify-center gap-2 rounded-full bg-kc-navy px-6 py-3.5 font-semibold text-white shadow-lg shadow-kc-navy/20 transition hover:-translate-y-0.5 hover:bg-kc-ink disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0"
          >
            {isLoading ? (
              <>
                <Loader className="h-5 w-5 animate-spin" aria-hidden="true" /> Subscribing…
              </>
            ) : status === 'success' ? (
              <>
                <CheckCircle className="h-5 w-5" aria-hidden="true" /> Subscribed!
              </>
            ) : (
              <>
                Subscribe <Mail className="h-5 w-5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </>
            )}
          </button>
          <p className="text-center text-xs text-slate-500">We respect your privacy. Unsubscribe at any time.</p>
        </form>
      </div>
    </section>
  );
}
