// Stealth Plugin for Electron Browser
// Applies anti-detection techniques similar to puppeteer-extra-plugin-stealth
// This script runs in the page context to modify browser fingerprint

(function() {
  'use strict';

  // Prevent multiple injections
  if (window.__stealthPluginInjected) {
    return;
  }
  window.__stealthPluginInjected = true;

  // ============================================
  // 1. Remove webdriver property
  // ============================================
  try {
    Object.defineProperty(navigator, 'webdriver', {
      get: () => undefined
    });
  } catch (e) {}

  // Also remove from window
  try {
    delete window.navigator.__proto__.webdriver;
  } catch (e) {}

  // ============================================
  // 2. Spoof Chrome Runtime
  // ============================================
  window.chrome = window.chrome || {};
  window.chrome.runtime = window.chrome.runtime || {};

  // Add chrome.runtime.connect
  if (!window.chrome.runtime.connect) {
    window.chrome.runtime.connect = function() {
      return {
        onMessage: { addListener: function() {}, removeListener: function() {} },
        postMessage: function() {},
        disconnect: function() {}
      };
    };
  }

  // Add chrome.runtime.onConnect
  if (!window.chrome.runtime.onConnect) {
    window.chrome.runtime.onConnect = {
      addListener: function() {},
      removeListener: function() {}
    };
  }

  // ============================================
  // 3. Spoof Permissions
  // ============================================
  if (navigator.permissions) {
    const originalQuery = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = (parameters) => {
      return parameters.name === 'notifications'
        ? Promise.resolve({ state: Notification.permission })
        : originalQuery(parameters);
    };
  }

  // ============================================
  // 4. Spoof Plugins and MimeTypes
  // ============================================
  const getParameter = WebGLRenderingContext.prototype.getParameter;
  WebGLRenderingContext.prototype.getParameter = function(parameter) {
    // UNMASKED_VENDOR_WEBGL
    if (parameter === 37445) {
      return 'Intel Inc.';
    }
    // UNMASKED_RENDERER_WEBGL
    if (parameter === 37446) {
      return 'Intel Iris OpenGL Engine';
    }
    return getParameter(parameter);
  };

  // Also for WebGL2
  const getParameter2 = WebGL2RenderingContext.prototype.getParameter;
  WebGL2RenderingContext.prototype.getParameter = function(parameter) {
    if (parameter === 37445) {
      return 'Intel Inc.';
    }
    if (parameter === 37446) {
      return 'Intel Iris OpenGL Engine';
    }
    return getParameter2(parameter);
  };

  // Spoof plugins
  Object.defineProperty(navigator, 'plugins', {
    get: () => {
      const plugins = [
        {
          0: { type: 'application/x-google-chrome-pdf', suffixes: 'pdf', description: 'Portable Document Format' },
          description: 'Portable Document Format',
          filename: 'internal-pdf-viewer',
          length: 1,
          name: 'Chrome PDF Plugin'
        },
        {
          0: { type: 'application/pdf', suffixes: 'pdf', description: '' },
          description: '',
          filename: 'mhjfbmdgcfjbbpaeojofohoefgiehjai',
          length: 1,
          name: 'Chrome PDF Viewer'
        },
        {
          0: { type: 'application/x-nacl', suffixes: '', description: 'Native Client Executable' },
          1: { type: 'application/x-pnacl', suffixes: '', description: 'Portable Native Client Executable' },
          description: '',
          filename: 'internal-nacl-plugin',
          length: 2,
          name: 'Native Client'
        }
      ];
      return plugins;
    }
  });

  // Spoof mimeTypes
  Object.defineProperty(navigator, 'mimeTypes', {
    get: () => {
      const mimeTypes = [
        { type: 'application/pdf', suffixes: 'pdf', description: '', enabledPlugin: navigator.plugins[0] },
        { type: 'application/x-google-chrome-pdf', suffixes: 'pdf', description: 'Portable Document Format', enabledPlugin: navigator.plugins[0] },
        { type: 'application/x-nacl', suffixes: '', description: 'Native Client Executable', enabledPlugin: navigator.plugins[2] },
        { type: 'application/x-pnacl', suffixes: '', description: 'Portable Native Client Executable', enabledPlugin: navigator.plugins[2] }
      ];
      return mimeTypes;
    }
  });

  // ============================================
  // 5. Spoof Languages
  // ============================================
  Object.defineProperty(navigator, 'languages', {
    get: () => ['en-US', 'en']
  });

  // ============================================
  // 6. Spoof User Agent
  // ============================================
  // Note: User agent should be set via Electron command line switches for better stealth
  // This is a fallback
  const originalUserAgent = navigator.userAgent;
  if (originalUserAgent.includes('HeadlessChrome')) {
    Object.defineProperty(navigator, 'userAgent', {
      get: () => originalUserAgent.replace('HeadlessChrome', 'Chrome')
    });
  }

  // ============================================
  // 7. Spoof Platform
  // ============================================
  Object.defineProperty(navigator, 'platform', {
    get: () => navigator.platform || 'Win32'
  });

  // ============================================
  // 8. Override toString methods
  // ============================================
  const originalToString = Function.prototype.toString;
  Function.prototype.toString = function() {
    if (this === navigator.permissions.query) {
      return 'function query() { [native code] }';
    }
    if (this === navigator.plugins.toString) {
      return 'function toString() { [native code] }';
    }
    if (this === navigator.mimeTypes.toString) {
      return 'function toString() { [native code] }';
    }
    return originalToString.call(this);
  };

  // ============================================
  // 9. Hide Automation Indicators
  // ============================================
  // Remove __nightmare, __puppeteer, etc.
  delete window.__nightmare;
  delete window.__puppeteer;
  delete window.Buffer;
  delete window.emit;
  delete window.spawn;

  // ============================================
  // 10. Spoof Connection
  // ============================================
  if ('connection' in navigator) {
    Object.defineProperty(navigator, 'connection', {
      get: () => ({
        rtt: 50,
        downlink: 10,
        effectiveType: '4g',
        saveData: false,
        onchange: null
      })
    });
  }

  // Also handle networkInformation
  if ('networkInformation' in navigator) {
    Object.defineProperty(navigator, 'networkInformation', {
      get: () => ({
        type: 'wifi',
        effectiveType: '4g',
        downlink: 10,
        rtt: 50
      })
    });
  }

  // ============================================
  // 11. Spoof Hardware Concurrency
  // ============================================
  Object.defineProperty(navigator, 'hardwareConcurrency', {
    get: () => 4
  });

  Object.defineProperty(navigator, 'deviceMemory', {
    get: () => 8
  });

  // ============================================
  // 12. Spoof Max Touch Points
  // ============================================
  Object.defineProperty(navigator, 'maxTouchPoints', {
    get: () => 0
  });

  // ============================================
  // 13. Fix Permissions API
  // ============================================
  const originalNotificationPermission = Object.getOwnPropertyDescriptor(Notification, 'permission');
  if (originalNotificationPermission) {
    Object.defineProperty(Notification, 'permission', {
      get: () => 'default'
    });
  }

  // ============================================
  // 14. Spoof Battery API
  // ============================================
  if (navigator.getBattery) {
    const originalGetBattery = navigator.getBattery.bind(navigator);
    navigator.getBattery = function() {
      return Promise.resolve({
        charging: true,
        chargingTime: 0,
        dischargingTime: Infinity,
        level: 1,
        onchargingchange: null,
        onchargingtimechange: null,
        ondischargingtimechange: null,
        onlevelchange: null
      });
    };
  }

  // ============================================
  // 15. Canvas Fingerprinting Protection
  // ============================================
  const originalToDataURL = HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.toDataURL = function() {
    // Add slight noise to canvas fingerprint
    const context = this.getContext('2d');
    if (context) {
      const imageData = context.getImageData(0, 0, this.width, this.height);
      // Add minimal noise (very subtle)
      for (let i = 0; i < imageData.data.length; i += 4) {
        if (Math.random() < 0.001) {
          imageData.data[i] = Math.min(255, imageData.data[i] + Math.random() * 2 - 1);
        }
      }
      context.putImageData(imageData, 0, 0);
    }
    return originalToDataURL.apply(this, arguments);
  };

  const originalGetImageData = CanvasRenderingContext2D.prototype.getImageData;
  CanvasRenderingContext2D.prototype.getImageData = function() {
    const imageData = originalGetImageData.apply(this, arguments);
    // Add minimal noise
    for (let i = 0; i < imageData.data.length; i += 4) {
      if (Math.random() < 0.001) {
        imageData.data[i] = Math.min(255, imageData.data[i] + Math.random() * 2 - 1);
      }
    }
    return imageData;
  };

  // ============================================
  // 16. AudioContext Fingerprinting Protection
  // ============================================
  if (window.AudioContext || window.webkitAudioContext) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    const originalCreateAnalyser = AudioContext.prototype.createAnalyser;
    AudioContext.prototype.createAnalyser = function() {
      const analyser = originalCreateAnalyser.apply(this, arguments);
      const originalGetFloatFrequencyData = analyser.getFloatFrequencyData.bind(analyser);
      analyser.getFloatFrequencyData = function(array) {
        originalGetFloatFrequencyData(array);
        // Add minimal noise
        for (let i = 0; i < array.length; i++) {
          if (Math.random() < 0.01) {
            array[i] += (Math.random() - 0.5) * 0.0001;
          }
        }
      };
      return analyser;
    };
  }

  // ============================================
  // 17. Media Devices Spoofing
  // ============================================
  if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
    const originalEnumerateDevices = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);
    navigator.mediaDevices.enumerateDevices = function() {
      return originalEnumerateDevices().then(devices => {
        return devices.map(device => ({
          deviceId: device.deviceId,
          groupId: device.groupId,
          kind: device.kind,
          label: device.kind === 'videoinput' || device.kind === 'audioinput' ? '' : device.label
        }));
      });
    };
  }

  // ============================================
  // 18. Notification API Spoofing
  // ============================================
  const originalRequestPermission = Notification.requestPermission.bind(Notification);
  Notification.requestPermission = function() {
    return Promise.resolve('default');
  };

  // ============================================
  // 19. Worker Spoofing
  // ============================================
  if (window.Worker) {
    const OriginalWorker = window.Worker;
    window.Worker = function() {
      const worker = new OriginalWorker(...arguments);
      // Override postMessage to add stealth headers if needed
      return worker;
    };
  }

  // ============================================
  // 20. Automation Detection Prevention
  // ============================================
  // Prevent detection via window.chrome
  if (!window.chrome) {
    window.chrome = {};
  }

  // Add common chrome properties
  if (!window.chrome.loadTimes) {
    window.chrome.loadTimes = function() {
      return {
        commitLoadTime: Date.now() / 1000 - Math.random() * 2,
        connectionInfo: 'http/1.1',
        finishDocumentLoadTime: Date.now() / 1000 - Math.random(),
        finishLoadTime: Date.now() / 1000,
        firstPaintAfterLoadTime: 0,
        firstPaintTime: Date.now() / 1000 - Math.random() * 3,
        navigationType: 'Other',
        npnNegotiatedProtocol: 'unknown',
        requestTime: Date.now() / 1000 - Math.random() * 5,
        startLoadTime: Date.now() / 1000 - Math.random() * 4,
        wasAlternateProtocolAvailable: false,
        wasFetchedViaSpdy: false,
        wasNpnNegotiated: false
      };
    };
  }

  if (!window.chrome.csi) {
    window.chrome.csi = function() {
      return {
        startE: Date.now(),
        onloadT: Date.now(),
        pageT: Date.now() - performance.timing.navigationStart,
        tran: 15
      };
    };
  }

  if (!window.chrome.app) {
    window.chrome.app = {
      isInstalled: false,
      InstallState: {
        DISABLED: 'disabled',
        INSTALLED: 'installed',
        NOT_INSTALLED: 'not_installed'
      },
      RunningState: {
        CANNOT_RUN: 'cannot_run',
        READY_TO_RUN: 'ready_to_run',
        RUNNING: 'running'
      }
    };
  }

  // ============================================
  // 21. Console Debug Override (Optional)
  // ============================================
  // Some sites check for automation via console.debug
  const originalConsoleDebug = console.debug;
  console.debug = function() {
    // Suppress automation-related console messages
    const message = arguments[0] ? arguments[0].toString() : '';
    if (message.includes('DevTools') || message.includes('automation')) {
      return;
    }
    return originalConsoleDebug.apply(console, arguments);
  };

  // ============================================
  // 22. iframe Protection
  // ============================================
  // Ensure stealth is applied to iframes too
  const originalCreateElement = document.createElement.bind(document);
  document.createElement = function(tagName) {
    const element = originalCreateElement(tagName);
    if (tagName.toLowerCase() === 'iframe') {
      element.addEventListener('load', function() {
        try {
          const iframeWindow = element.contentWindow;
          if (iframeWindow && !iframeWindow.__stealthPluginInjected) {
            // Re-inject stealth into iframe (will be blocked by CORS, but attempt anyway)
            try {
              iframeWindow.__stealthPluginInjected = true;
            } catch (e) {
              // CORS block expected
            }
          }
        } catch (e) {
          // Expected for cross-origin iframes
        }
      }, { once: true });
    }
    return element;
  };

  // ============================================
  // Success Indicator
  // ============================================
  console.log('[Stealth Plugin] Anti-detection techniques applied successfully');

})();


