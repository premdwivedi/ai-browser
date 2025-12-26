// Workflow Recorder - Injected into BrowserView to capture user actions
// This script runs in the page context and records DOM events

(function() {
  'use strict';

  // Only create one recorder instance
  if (window.__workflowRecorder) {
    return;
  }

  let isRecording = false;
  let events = [];
  let startTime = null;

  // Helper function to generate CSS selector for an element
  function generateSelector(element) {
    if (!element || !element.tagName) return '';

    // Try ID first (most specific)
    if (element.id) {
      return `#${element.id}`;
    }

    // Try name attribute
    if (element.name) {
      return `${element.tagName.toLowerCase()}[name="${element.name}"]`;
    }

    // Try aria-label
    if (element.getAttribute('aria-label')) {
      return `${element.tagName.toLowerCase()}[aria-label="${element.getAttribute('aria-label')}"]`;
    }

    // Try class names (use first class)
    if (element.className && typeof element.className === 'string' && element.className.trim()) {
      const firstClass = element.className.split(/\s+/)[0];
      if (firstClass) {
        return `${element.tagName.toLowerCase()}.${firstClass}`;
      }
    }

    // Try data attributes
    for (let attr of element.attributes) {
      if (attr.name.startsWith('data-') && attr.value) {
        return `${element.tagName.toLowerCase()}[${attr.name}="${attr.value}"]`;
      }
    }

    // Fallback: tag name with parent context
    const parent = element.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children);
      const index = siblings.indexOf(element);
      if (index >= 0) {
        return `${element.tagName.toLowerCase()}:nth-child(${index + 1})`;
      }
    }

    // Last resort: just tag name
    return element.tagName.toLowerCase();
  }

  // Helper function to get element info
  function getElementInfo(element) {
    if (!element) return {};

    return {
      tagName: element.tagName ? element.tagName : '', // Backend expects tagName (uppercase)
      tag: element.tagName ? element.tagName.toLowerCase() : '', // Also include lowercase for compatibility
      id: element.id || '',
      className: element.className || '',
      name: element.name || '',
      placeholder: element.placeholder || '',
      ariaLabel: element.getAttribute('aria-label') || '',
      innerText: element.innerText ? element.innerText.substring(0, 100) : '',
      value: element.value ? element.value.substring(0, 100) : '',
      type: element.type || '',
      href: element.href || '',
      role: element.getAttribute('role') || ''
    };
  }

  function recordEvent(type, element, additionalData = {}) {
    if (!isRecording) {
      return;
    }

    try {
      const event = {
        type: type,
        eventType: type, // Backend expects both
        timestamp: Date.now(),
        url: window.location.href,
        title: document.title,
        ...additionalData
      };

      if (element) {
        try {
          event.selector = generateSelector(element);
          event.selectorHint = event.selector; // Backend expects both
          event.selectors = [event.selector]; // Some code expects array
          
          const elementInfo = getElementInfo(element);
          Object.assign(event, elementInfo);
          
          // Get bounding rect for click events
          if (type === 'click' && element.getBoundingClientRect) {
            const rect = element.getBoundingClientRect();
            event.offsetX = additionalData.offsetX || rect.left + rect.width / 2;
            event.offsetY = additionalData.offsetY || rect.top + rect.height / 2;
          }
        } catch (err) {
          console.warn('[Recorder] Error processing element info:', err);
        }
      }

      events.push(event);
    } catch (err) {
      // Ignore event recording errors
    }
  }

  // Click handler
  function handleClick(event) {
    if (!isRecording) return;
    
    // Don't record clicks on the recorder UI itself
    if (event.target.closest && event.target.closest('[data-recorder-ignore]')) {
      return;
    }

    recordEvent('click', event.target, {
      offsetX: event.clientX,
      offsetY: event.clientY
    });
  }

  // Input handler (for form inputs)
  function handleInput(event) {
    if (!isRecording) return;
    
    // Don't record inputs on the recorder UI itself
    if (event.target.closest && event.target.closest('[data-recorder-ignore]')) {
      return;
    }

    // Only record input events, not every keystroke
    // We'll record on blur or Enter key
    const element = event.target;
    
    // Record input type
    recordEvent('input', element, {
      inputType: event.inputType || 'insertText',
      value: element.value ? element.value.substring(0, 100) : ''
    });
  }

  // Focus handler (to track which fields are being used)
  function handleFocus(event) {
    if (!isRecording) return;
    
    if (event.target.closest && event.target.closest('[data-recorder-ignore]')) {
      return;
    }

    // Only record focus on interactive elements
    const tag = event.target.tagName?.toLowerCase();
    if (['input', 'textarea', 'select', 'button', 'a'].includes(tag) || 
        event.target.contentEditable === 'true') {
      recordEvent('focus', event.target);
    }
  }

  // Navigation handler
  function handleNavigation() {
    if (!isRecording) return;
    
    recordEvent('navigation', null, {
      url: window.location.href,
      title: document.title
    });
  }

  // Record navigation event (can be called externally)
  function recordNavigation() {
    if (!isRecording) return;
    
    recordEvent('navigation', null, {
      url: window.location.href,
      title: document.title
    });
  }

  // Start recording
  function start() {
    if (isRecording) {
      return true;
    }

    try {
      isRecording = true;
      events = [];
      startTime = Date.now();

      try {
        document.addEventListener('click', handleClick, true);
        document.addEventListener('input', handleInput, true);
        document.addEventListener('focus', handleFocus, true);
        window.addEventListener('popstate', handleNavigation);
      } catch (err) {
        // Ignore listener attachment errors
      }
      
      let lastUrl = window.location.href;
      const checkNavigation = setInterval(() => {
        if (window.location.href !== lastUrl) {
          lastUrl = window.location.href;
          handleNavigation();
        }
        if (!isRecording) {
          clearInterval(checkNavigation);
        }
      }, 100);

      recordEvent('navigation', null, {
        url: window.location.href,
        title: document.title
      });

      return true;
    } catch (error) {
      isRecording = false;
      return false;
    }
  }

  function stop() {
    if (!isRecording) {
      return [];
    }

    isRecording = false;

    document.removeEventListener('click', handleClick, true);
    document.removeEventListener('input', handleInput, true);
    document.removeEventListener('focus', handleFocus, true);
    window.removeEventListener('popstate', handleNavigation);

    const recordedEvents = [...events];
    events = [];
    startTime = null;

    return recordedEvents;
  }

  function getEvents() {
    return JSON.parse(JSON.stringify(events));
  }

  // Check if recording
  function isRecordingActive() {
    return isRecording;
  }

  // Expose recorder API
  window.__workflowRecorder = {
    start: start,
    stop: stop,
    getEvents: getEvents,
    isRecording: isRecordingActive,
    recordNavigation: recordNavigation
  };

})();

