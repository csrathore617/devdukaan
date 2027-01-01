import { useEffect, useState } from 'react';
import Header from './components/Header';
import HeroSection from './components/HeroSection';
import ServicesSection from './components/ServicesSection';
import PortfolioSection from './components/PortfolioSection';
import WhyChooseUsSection from './components/WhyChooseUsSection';
import TechnologiesSection from './components/TechnologiesSection';
import DevelopmentProcessSection from './components/DevelopmentProcessSection';
import ClientsSection from './components/ClientsSection';
import TestimonialsSection from './components/TestimonialsSection';
import FAQSection from './components/FAQSection';
import ContactSection from './components/ContactSection';
import Footer from './components/Footer';
import EnquiryModal from './components/EnquiryModal';
import EnquiryPopup from './components/EnquiryPopup';
import EnquiryBadge from './components/EnquiryBadge';
import FloatingWhatsAppButton from './components/FloatingWhatsAppButton';
import FeaturesIncludedSection from './components/FeaturesIncludedSection';
import FloatingCallButton from './components/FloatingCallButton';
import ServiceRibbons from './components/ServiceRibbons';
import PackagesSection from './components/PackagesSection';
import PrivacyPolicy from './pages/PrivacyPolicy';
import Terms from './pages/Terms';
import CareerPilot from './pages/CareerPilot';
import RestaurantApp from './pages/RestaurantAppEntry';
import QrMenu from './pages/QrMenu';
import AppUpdate from './pages/AppUpdate';

const PAGE_METADATA = {
  '/': {
    title: 'DevDukaan.in | Website & Mobile App Development',
    description: 'DevDukaan.in develops modern websites, custom web applications and Android & iOS mobile apps for businesses.',
  },
  '/privacy-policy': {
    title: 'Privacy Policy | DevDukaan.in',
    description: 'Read how DevDukaan.in collects, uses and protects information submitted through its website enquiry form.',
  },
  '/terms': {
    title: 'Terms & Conditions | DevDukaan.in',
    description: 'Review the terms for DevDukaan.in website, web application, mobile application and software development services.',
  },
  '/careerpilot': {
    title: 'CareerPilot | AI-Powered Job Discovery by DevDukaan',
    description: 'Discover CareerPilot, DevDukaan’s planned career management workspace for job discovery, application tracking and resume organization.',
  },
  '/careerpilot/login': {
    title: 'CareerPilot Login | DevDukaan',
    description: 'Create a CareerPilot account or sign in to your DevDukaan CareerPilot workspace.',
  },
  '/careerpilot/signup': {
    title: 'Create a CareerPilot Account | DevDukaan',
    description: 'Create your DevDukaan CareerPilot account.',
  },
  '/careerpilot/android': {
    title: 'CareerPilot Android App | DevDukaan',
    description: 'CareerPilot for Android is not published yet. Download information will be shared here when an APK is available.',
  },
  '/restaurant': {
    title: 'BillBites | Restaurant POS by DevDukaan',
    description: 'A mobile-friendly restaurant POS demo for billing, kitchen orders, menu and inventory management.',
  },
};

export default function App() {
  const [modalOpen, setModalOpen] = useState(false);
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  // The Android app is the restaurant POS, so it opens there instead of on the website.
  const isNativeApp = Boolean(window.Capacitor?.isNativePlatform?.());
  const isRestaurant = path === '/restaurant' || path.startsWith('/restaurant/') || isNativeApp;
  const metadataPath = isRestaurant ? '/restaurant' : PAGE_METADATA[path] ? path : '/';
  const pageMetadata = PAGE_METADATA[metadataPath];

  useEffect(() => {
    const canonicalUrl = `https://www.devdukaan.in${metadataPath === '/' ? '/' : metadataPath}`;
    document.title = pageMetadata.title;
    const icon = document.querySelector('link[rel="icon"]');
    if (icon && metadataPath === '/restaurant') {
      icon.type = 'image/svg+xml';
      icon.href = '/billbites-logo.svg';
    }
    document.querySelector('meta[name="description"]')?.setAttribute('content', pageMetadata.description);
    const robots = metadataPath === '/restaurant' || metadataPath === '/careerpilot/login' || metadataPath === '/careerpilot/signup' || metadataPath === '/careerpilot/app'
      ? 'noindex, nofollow'
      : 'index, follow';
    document.querySelector('meta[name="robots"]')?.setAttribute('content', robots);
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', canonicalUrl);
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', pageMetadata.title);
    document.querySelector('meta[property="og:description"]')?.setAttribute('content', pageMetadata.description);
    document.querySelector('meta[property="og:url"]')?.setAttribute('content', canonicalUrl);
    document.querySelector('meta[name="twitter:title"]')?.setAttribute('content', pageMetadata.title);
    document.querySelector('meta[name="twitter:description"]')?.setAttribute('content', pageMetadata.description);
  }, [pageMetadata, metadataPath]);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const elements = document.querySelectorAll('[data-reveal]');
    if (!('IntersectionObserver' in window)) {
      elements.forEach(element => element.classList.add('is-visible'));
      return undefined;
    }

    document.documentElement.classList.add('motion-ready');
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -36px 0px' });

    elements.forEach(element => observer.observe(element));
    return () => {
      observer.disconnect();
      document.documentElement.classList.remove('motion-ready');
    };
  }, []);

  if (path.startsWith('/menu/')) return <QrMenu path={path} />;
  if (path === '/privacy-policy') return <PrivacyPolicy />;
  if (path === '/terms') return <Terms />;
  if (isRestaurant) return <><RestaurantApp path={path} />{isNativeApp && <AppUpdate />}</>;
  if (path === '/careerpilot' || path.startsWith('/careerpilot/')) {
    return <CareerPilot path={path} />;
  }

  return (
    <>
      <div className="announcement-bar" role="status">
        <div className="announcement-viewport" aria-label="DevDukaan services">
          <div className="announcement-track">
            <span><i className="announcement-dot" aria-hidden="true" /> Thoughtful digital products for ambitious businesses</span>
            <span>Websites <b aria-hidden="true">·</b> Web apps <b aria-hidden="true">·</b> Mobile apps</span>
            <span>Responsive design <b aria-hidden="true">·</b> Reliable development</span>
            <span aria-hidden="true"><i className="announcement-dot" /> Thoughtful digital products for ambitious businesses</span>
            <span aria-hidden="true">Websites <b>·</b> Web apps <b>·</b> Mobile apps</span>
            <span aria-hidden="true">Responsive design <b>·</b> Reliable development</span>
          </div>
        </div>
      </div>
      <Header onQuote={() => setModalOpen(true)} />
      <main>
        <HeroSection onQuote={() => setModalOpen(true)} />
        <ServiceRibbons
          variant="yellowGreen"
          labels={['WEBSITE DEVELOPMENT', 'MOBILE-FIRST DESIGN', 'RESPONSIVE DESIGN', 'FAST DELIVERY']}
          >Website development and mobile-first design</ServiceRibbons>
        <ServicesSection onQuote={() => setModalOpen(true)} />
        <ServiceRibbons
          variant="orangeNavy"
          labels={['CUSTOM WEB APPLICATIONS', 'AI-POWERED SOLUTIONS', 'SECURE DEVELOPMENT', 'DIGITAL GROWTH']}
          >Custom web applications and secure development</ServiceRibbons>
        <FeaturesIncludedSection />
        <ServiceRibbons
          variant="cyanBlue"
          labels={['SEO READY', 'SPEED OPTIMIZATION', 'PREMIUM UI/UX', 'CREATIVE DESIGN']}
          >SEO ready websites and premium user experience</ServiceRibbons>
        <PortfolioSection />
        <ServiceRibbons
          variant="purpleBlue"
          labels={['E-COMMERCE SOLUTIONS', 'PERFORMANCE OPTIMIZATION', 'WEBSITE MAINTENANCE', 'CREATIVE DESIGN']}
          >E-commerce solutions and performance optimization</ServiceRibbons>
        <WhyChooseUsSection />
        <TechnologiesSection />
        <PackagesSection onQuote={() => setModalOpen(true)} />
        <ServiceRibbons
          variant="whiteBlue"
          labels={['PREMIUM UI/UX', 'FAST DELIVERY', 'SECURE DEVELOPMENT', 'DIGITAL GROWTH']}
          >Premium design and reliable delivery</ServiceRibbons>
        <DevelopmentProcessSection />
        <ClientsSection />
        <TestimonialsSection onQuote={() => setModalOpen(true)} />
        <FAQSection />
        <ContactSection />
      </main>
      <Footer />
      <EnquiryBadge onClick={() => setModalOpen(true)} />
      <EnquiryModal isOpen={modalOpen} onClose={() => setModalOpen(false)} />
      <EnquiryPopup modalOpen={modalOpen} />
      <FloatingCallButton modalOpen={modalOpen} />
      <FloatingWhatsAppButton modalOpen={modalOpen} />
    </>
  );
}
