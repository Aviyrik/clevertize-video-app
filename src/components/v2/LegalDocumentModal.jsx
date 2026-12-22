import React, { useState, useEffect } from 'react';
import { X, FileText, ShieldCheck, Printer, Scale } from 'lucide-react';
import { LEGAL_UPDATED, PRIVACY, TERMS } from '../../site/legal.js';

export default function LegalDocumentModal({
  isOpen,
  onClose,
  initialTab = 'terms', // 'terms' | 'privacy'
}) {
  const [activeTab, setActiveTab] = useState(initialTab);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab === 'privacy' ? 'privacy' : 'terms');
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;
  const doc = activeTab === 'terms' ? TERMS : PRIVACY; // the same text as the website's /terms and /privacy pages

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        backgroundColor: 'rgba(10, 10, 9, 0.82)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px 16px',
        animation: 'fadeIn 0.2s ease-out',
      }}
      onClick={onClose}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: '820px',
          maxHeight: '90vh',
          backgroundColor: '#121211',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          borderRadius: 16,
          boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(244, 244, 236, 0.15)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: 'var(--cc-text-1)',
          fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div
          style={{
            padding: '18px 24px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            flexWrap: 'wrap',
            backgroundColor: 'rgba(25, 25, 23, 0.8)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                backgroundColor: 'rgba(244, 244, 236, 0.075)',
                color: 'var(--cc-emphasis)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1px solid rgba(244, 244, 236, 0.27)',
              }}
            >
              <Scale size={18} />
            </div>
            <div>
              <div style={{ fontSize: 16, fontWeight: 600, color: '#FFFFFF', letterSpacing: '-0.01em' }}>
                CleverCut Legal & Policy
              </div>
              <div style={{ fontSize: 12, color: 'var(--cc-text-2)' }}>
                Commercial video creation platform policies
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={handlePrint}
              title="Print document"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 12px',
                borderRadius: 8,
                fontSize: 12,
                fontWeight: 600,
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                color: 'var(--cc-text-1)',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.12)';
                e.currentTarget.style.color = '#FFFFFF';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.06)';
                e.currentTarget.style.color = 'var(--cc-text-1)';
              }}
            >
              <Printer size={13} />
              <span>Print</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              title="Close (Esc)"
              style={{
                width: 32,
                height: 32,
                borderRadius: 8,
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                color: 'var(--cc-text-2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(255, 122, 107, 0.15)';
                e.currentTarget.style.color = 'var(--cc-danger)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.06)';
                e.currentTarget.style.color = 'var(--cc-text-2)';
              }}
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Tab Selection */}
        <div
          style={{
            padding: '10px 24px',
            backgroundColor: 'rgba(18, 18, 17, 0.95)',
            borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
            display: 'flex',
            gap: 12,
          }}
        >
          <button
            type="button"
            onClick={() => setActiveTab('terms')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '8px 16px',
              borderRadius: 8,
              fontSize: 13,
              fontWeight: activeTab === 'terms' ? 600 : 500,
              backgroundColor: activeTab === 'terms' ? 'rgba(244, 244, 236, 0.075)' : 'transparent',
              color: activeTab === 'terms' ? 'var(--cc-emphasis)' : 'var(--cc-text-2)',
              border: activeTab === 'terms' ? '1px solid rgba(244, 244, 236, 0.315)' : '1px solid transparent',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            <FileText size={15} />
            <span>Terms of Service</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('privacy')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '8px 16px',
              borderRadius: 8,
              fontSize: 13,
              fontWeight: activeTab === 'privacy' ? 600 : 500,
              backgroundColor: activeTab === 'privacy' ? 'rgba(244, 244, 236, 0.075)' : 'transparent',
              color: activeTab === 'privacy' ? 'var(--cc-emphasis)' : 'var(--cc-text-2)',
              border: activeTab === 'privacy' ? '1px solid rgba(244, 244, 236, 0.315)' : '1px solid transparent',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            <ShieldCheck size={15} />
            <span>Privacy Policy</span>
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '28px 32px',
            fontSize: 13,
            lineHeight: 1.65,
            color: 'var(--cc-text-1)',
          }}
        >
          <h1 style={{ fontSize: 22, fontWeight: 600, color: 'var(--cc-text-1)', margin: '0 0 4px', letterSpacing: '-0.02em' }}>{doc.title}</h1>
          <p style={{ fontSize: 12, color: 'var(--cc-text-3)', margin: '0 0 12px' }}>Last updated {LEGAL_UPDATED}</p>
          <p style={{ margin: '0 0 20px' }}>{doc.intro}</p>
          {doc.sections.map((section) => (
            <section key={section.h} style={{ marginBottom: 20 }}>
              <h2 style={{ fontSize: 15, fontWeight: 600, color: 'var(--cc-text-1)', margin: '0 0 6px' }}>{section.h}</h2>
              {section.p?.map((text) => <p key={text} style={{ margin: '0 0 8px', color: 'var(--cc-text-2)' }}>{text}</p>)}
              {section.list && (
                <ul style={{ margin: '0 0 8px', paddingLeft: 20, listStyle: 'disc', color: 'var(--cc-text-2)' }}>
                  {section.list.map((text) => <li key={text}>{text}</li>)}
                </ul>
              )}
              {section.after?.map((text) => <p key={text} style={{ margin: '0 0 8px', color: 'var(--cc-text-2)' }}>{text}</p>)}
            </section>
          ))}
        </div>

        {/* Modal Footer */}
        <div
          style={{
            padding: '16px 24px',
            borderTop: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'rgba(25, 25, 23, 0.95)',
          }}
        >
          <div style={{ fontSize: 12, color: 'var(--cc-text-2)' }}>
            {activeTab === 'terms' ? 'Reading CleverCut Terms of Service' : 'Reading CleverCut Privacy Policy'}
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '8px 20px',
              borderRadius: 999,
              fontSize: 13,
              fontWeight: 600,
              backgroundColor: 'var(--cc-action)',
              color: 'var(--cc-on-action)',
              border: 'none',
              cursor: 'pointer',
              transition: 'opacity 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.opacity = '0.9';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.opacity = '1';
            }}
          >
            I Understand & Close
          </button>
        </div>
      </div>
    </div>
  );
}
