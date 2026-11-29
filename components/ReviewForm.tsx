"use client";

import { useState, type FormEvent } from "react";

export default function ReviewForm({ productId }: { productId: string }) {
  const [rating, setRating] = useState(5);
  const [name, setName] = useState("");
  const [comment, setComment] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      let deviceId = "";
      try {
        deviceId = localStorage.getItem("city-sports-review-device") || "";
        if (!deviceId) {
          deviceId = crypto.randomUUID();
          localStorage.setItem("city-sports-review-device", deviceId);
        }
      } catch {
        deviceId = crypto.randomUUID();
      }
      const response = await fetch("/api/product-reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, rating, name, comment, website, deviceId }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Your review could not be sent.");
      setName("");
      setComment("");
      setWebsite("");
      setRating(5);
      setMessage("Thanks! Your review is waiting for approval.");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Your review could not be sent.");
    } finally {
      setBusy(false);
    }
  };

  return <form className="cs-review-form" onSubmit={(event) => void submit(event)}>
    <h3>Write a review</h3>
    <fieldset disabled={busy}>
      <legend>Your rating</legend>
      <div className="cs-review-stars" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((value) => <button
          key={value}
          type="button"
          role="radio"
          aria-checked={rating === value}
          aria-label={`${value} star${value === 1 ? "" : "s"}`}
          onClick={() => setRating(value)}
        >{value <= rating ? "★" : "☆"}</button>)}
      </div>
    </fieldset>
    <label>Name (optional)<input maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></label>
    <label>Comment (optional)<textarea maxLength={1000} rows={4} value={comment} onChange={(event) => setComment(event.target.value)} /></label>
    <label className="cs-review-honeypot" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} /></label>
    {error && <p className="cs-error" role="alert">{error}</p>}
    {message && <p className="cs-success" role="status">{message}</p>}
    <button className="cs-add" type="submit" disabled={busy}>{busy ? "Sending…" : "Submit review"}</button>
  </form>;
}
