import React, { useState } from 'react';
import { UrlScannerLoader } from './WorkflowLoadingScreen.jsx';
import { userFacingMessage } from '../../utils/brandSafeText.js';
import {
  X,
  Globe,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  RotateCcw,
  Store,
  FileText,
  MapPin,
  Tag,
  ExternalLink,
} from 'lucide-react';

export const STANDARD_BUSINESS_CATEGORIES = [
  'Saree, Clothing & Apparel',
  'Jewellery & Accessories',
  'Sweets, Bakery & Restaurant',
  'Kirana, Grocery & Supermarket',
  'Electronics, Mobile & Appliances',
  'Salon, Spa & Beauty',
  'Healthcare, Clinic & Pharmacy',
  'Real Estate & Home Decor',
  'Gym, Fitness & Yoga',
  'Education, Coaching & Tuition',
  'Automobile & Garage',
  'Other Local Business',
];

export default function UrlResearchModal({
  isOpen,
  onClose,
  onApplyUrlData,
  initialUrl = '',
  businessName = '',
  businessType = '',
  town = '',
}) {
  const [urlInput, setUrlInput] = useState(initialUrl || '');
  const [isScanning, setIsScanning] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Editable draft states after scan
  const isDefaultKanti = (businessName || '').trim().toLowerCase() === 'kanti sweets';
  const [draftBrand, setDraftBrand] = useState(isDefaultKanti ? '' : (businessName || ''));
  const [draftCategory, setDraftCategory] = useState(businessType || STANDARD_BUSINESS_CATEGORIES[0]);
  const [draftTown, setDraftTown] = useState(town || '');
  const [draftBrief, setDraftBrief] = useState('');
  const [draftProductPhoto, setDraftProductPhoto] = useState(null);

  // Reset/sync draft states whenever modal opens or initial props change
  React.useEffect(() => {
    if (isOpen) {
      setUrlInput(initialUrl || '');
      const isKanti = (businessName || '').trim().toLowerCase() === 'kanti sweets';
      setDraftBrand(isKanti ? '' : (businessName || ''));
      setDraftCategory(businessType || STANDARD_BUSINESS_CATEGORIES[0]);
      setDraftTown(town || '');
      setScanResult(null);
      setErrorMsg('');
      setDraftBrief('');
      setDraftProductPhoto(null);
    }
  }, [isOpen, initialUrl, businessName, businessType, town]);

  if (!isOpen) return null;

  const handleAnalyzeUrl = async () => {
    if (!urlInput.trim()) {
      setErrorMsg('Please paste a product link first.');
      return;
    }

    setIsScanning(true);
    setErrorMsg('');
    setScanResult(null); // a new scan replaces the last one; nothing is shown until this one succeeds

    try {
      const token = localStorage.getItem('clevertize_token');
      const res = await fetch('/api/research/url', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          url: urlInput.trim(),
        }),
      });

      const data = await res.json().catch(() => ({}));
      // Only a scan that read real details off the page counts: an unreachable site, a parked or empty page, or
      // anything else is a plain error — no result card, no fields filled in, no way on to the studio.
      if (!res.ok || !data || data.extracted !== true) {
        // A failed scan (422 with a code) says what is wrong with the user's own site ("it answered HTTP 404 Not
        // Found…"): the server wrote it for them, so it is shown as is. Anything else goes through the filter.
        const siteProblem = res.status === 422 && Boolean(data && data.code && data.error);
        throw Object.assign(new Error(data && data.error ? data.error : 'We couldn’t read that website. Check the address and try again.'), { siteProblem });
      }

      setScanResult(data);
      // every field from the page (an empty brand stays empty: it is never made up from the address)
      setDraftBrand(data.brandName || '');
      setDraftCategory(data.businessType || data.category || STANDARD_BUSINESS_CATEGORIES[STANDARD_BUSINESS_CATEGORIES.length - 1]);
      setDraftTown(data.town || '');
      setDraftBrief(data.suggestedBrief || '');
      setDraftProductPhoto(data.productPhoto || null);
    } catch (err) {
      console.warn('[research/url] error:', err.message);
      setScanResult(null);
      setErrorMsg(err.siteProblem ? err.message : userFacingMessage(err.message === 'Failed to fetch' ? 'We couldn’t reach CleverCut to scan the site. Check your connection and try again.' : err.message));
    } finally {
      setIsScanning(false);
    }
  };

  // The studio opens only from a scan that extracted the business from the page, with a name for it
  const canProceed = Boolean(scanResult && scanResult.extracted === true && draftBrand.trim() && draftBrief.trim());

  const handleProceed = () => {
    if (!canProceed) return;
    onApplyUrlData({
      websiteUrl: urlInput.trim(),
      businessName: draftBrand.trim(),
      businessType: draftCategory.trim(),
      town: draftTown.trim(),
      brief: draftBrief.trim(),
      productPhoto: draftProductPhoto,
    });
    onClose();
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(8px)',
        zIndex: 10000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
      onClick={onClose}
    >
      <div
        style={{
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-default)',
          borderRadius: 12,
          width: '100%',
          maxWidth: 680,
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.6)',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '18px 24px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'var(--bg-elevated)',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 8,
                backgroundColor: 'var(--accent-subtle)',
                color: 'var(--cc-emphasis)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Globe size={20} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: 'var(--text-primary)' }}>
                Start with a Product Link
              </h3>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
                We read that one page, take the product photo and draft the brief.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-tertiary)',
              cursor: 'pointer',
              padding: 6,
              borderRadius: 6,
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Body Content */}
        <div style={{ padding: '20px 24px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* URL Input */}
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>
              Link to one product page
            </label>
            <div className="url-scan-row" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <input
                type="text"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (errorMsg) setErrorMsg('');
                  // a scan belongs to the address it read: a new address needs its own scan
                  if (scanResult) setScanResult(null);
                }}
                placeholder="e.g. https://www.amazon.in/dp/… or yourstore.in/products/…"
                style={{
                  flex: '1 1 220px',
                  minWidth: 0,
                  padding: '10px 14px',
                  fontSize: 14,
                  backgroundColor: 'var(--bg-elevated)',
                  border: '1px solid var(--border-default)',
                  borderRadius: 8,
                  color: 'var(--text-primary)',
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAnalyzeUrl();
                }}
              />
              <button
                type="button"
                onClick={handleAnalyzeUrl}
                disabled={isScanning || !urlInput.trim()}
                style={{
                  // One primary action per view: Scan is primary until a site has been scanned
                  backgroundColor: scanResult ? 'var(--bg-elevated)' : 'var(--cc-action)',
                  border: scanResult ? '1px solid var(--border-default)' : 'none',
                  borderRadius: 999,
                  padding: '0 20px',
                  minHeight: 40,
                  justifyContent: 'center',
                  fontSize: 13,
                  fontWeight: 600,
                  color: scanResult ? 'var(--text-primary)' : 'var(--cc-on-action)',
                  cursor: isScanning || !urlInput.trim() ? 'not-allowed' : 'pointer',
                  opacity: isScanning || !urlInput.trim() ? 0.6 : 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                {isScanning ? (
                  <>
                    <RotateCcw size={14} className="spin" />
                    <span>Scanning…</span>
                  </>
                ) : (
                  <>
                    <Globe size={14} />
                    <span>Read Page</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Error Message */}
          {errorMsg && (
            <div
              role="alert"
              data-testid="url-scan-error"
              style={{
                backgroundColor: 'var(--error-subtle)',
                border: '1px solid var(--error)',
                borderRadius: 6,
                padding: '10px 14px',
                fontSize: 13,
                color: 'var(--error)',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <AlertTriangle size={16} />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Detailed Scanning Progress */}
          {isScanning && (
            <div style={{ marginTop: 8 }}>
              <UrlScannerLoader url={urlInput} compact={true} />
            </div>
          )}

          {/* Extracted Details & Review Section — only for a scan that read the business off the page */}
          {scanResult && scanResult.extracted === true && (
            <div
              data-testid="url-scan-result"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                border: '1px solid var(--border-default)',
                borderRadius: 8,
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
              }}
            >
              {/* Status: "extracted" means details came off the page, not that the request finished */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckCircle2 size={16} aria-hidden="true" style={{ color: 'var(--success)' }} />
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--success)' }}>
                  Successfully Extracted from Website
                </span>
              </div>
              {!scanResult.brandFound && (
                <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--cc-text-2)' }}>
                  <AlertTriangle size={14} aria-hidden="true" style={{ color: 'var(--warning)', flexShrink: 0 }} />
                  <span>The page doesn’t name the business, so type its name below.</span>
                </div>
              )}

              {/* Editable Fields */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                    Brand Name
                  </label>
                  <input
                    type="text"
                    value={draftBrand}
                    placeholder="Business name"
                    onChange={(e) => setDraftBrand(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      fontSize: 13,
                      backgroundColor: 'var(--bg-surface)',
                      border: '1px solid var(--border-default)',
                      borderRadius: 6,
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                    Business Category
                  </label>
                  <select
                    value={draftCategory}
                    onChange={(e) => setDraftCategory(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      fontSize: 13,
                      backgroundColor: 'var(--bg-surface)',
                      border: '1px solid var(--border-default)',
                      borderRadius: 6,
                      color: 'var(--text-primary)',
                      cursor: 'pointer',
                    }}
                  >
                    {!STANDARD_BUSINESS_CATEGORIES.includes(draftCategory) && draftCategory && (
                      <option value={draftCategory}>{draftCategory}</option>
                    )}
                    {STANDARD_BUSINESS_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Scraped Real Product Photo Preview */}
              {draftProductPhoto && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '10px 14px',
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-default)',
                    borderRadius: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, overflow: 'hidden' }}>
                    <img
                      src={draftProductPhoto.previewUrl || `data:${draftProductPhoto.mime || 'image/jpeg'};base64,${draftProductPhoto.data}`}
                      alt="Detected Product"
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: 6,
                        objectFit: 'cover',
                        border: '1px solid var(--border-subtle)',
                        backgroundColor: '#121211',
                        flexShrink: 0,
                      }}
                    />
                    <div style={{ overflow: 'hidden' }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span>Detected Product Photo</span>
                        <span style={{ fontSize: 12, padding: '1px 6px', borderRadius: 4, backgroundColor: 'rgba(95, 212, 174, 0.15)', color: 'var(--success)' }}>
                          Scraped from URL
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        Attached automatically to your brief.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDraftProductPhoto(null)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--text-tertiary)',
                      cursor: 'pointer',
                      fontSize: 12,
                      textDecoration: 'underline',
                      flexShrink: 0,
                    }}
                  >
                    Remove
                  </button>
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                  Drafted Brief
                </label>
                <textarea
                  value={draftBrief}
                  onChange={(e) => setDraftBrief(e.target.value)}
                  rows={3}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    fontSize: 13,
                    lineHeight: 1.5,
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-default)',
                    borderRadius: 6,
                    color: 'var(--text-primary)',
                    resize: 'vertical',
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div
          style={{
            padding: '16px 24px',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            backgroundColor: 'var(--bg-elevated)',
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'none',
              border: '1px solid var(--border-default)',
              borderRadius: 6,
              padding: '8px 16px',
              fontSize: 13,
              fontWeight: 600,
              color: 'var(--text-secondary)',
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>

          <button
            type="button"
            data-testid="url-scan-proceed"
            onClick={handleProceed}
            disabled={!canProceed}
            style={{
              backgroundColor: canProceed ? 'var(--cc-action)' : 'var(--bg-surface)',
              border: canProceed ? 'none' : '1px solid var(--border-default)',
              borderRadius: 999,
              padding: '9px 20px',
              fontSize: 13,
              fontWeight: 600,
              color: canProceed ? 'var(--cc-on-action)' : 'var(--text-primary)',
              cursor: canProceed ? 'pointer' : 'not-allowed',
              opacity: canProceed ? 1 : 0.6,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              boxShadow: canProceed ? 'inset 0 1px 0 rgba(255,255,255,0.35)' : 'none',
            }}
          >
            <span>Proceed to Studio with Brief</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
