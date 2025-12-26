// Loading Page Script - Team of Keys
// Checks backend health and communicates with main process

class LoadingManager {
  constructor() {
    this.startTime = Date.now();
    this.messages = [
      'Starting backend services...',
      'Initializing server connection...',
      'Checking health endpoint...',
      'Almost ready...'
    ];
    this.currentMessageIndex = 0;
    this.backendUrl = null;
    this.checkInterval = null;
    this.init();
  }

  init() {
    // Get backend URL from localStorage or use default
    this.backendUrl = localStorage.getItem('backend_url') || 'http://localhost:8000';
    
    this.updateLoadingText();
    this.simulateProgress();
    this.startBackendHealthCheck();

    // Update loading text every 3 seconds
    setInterval(() => {
      this.updateLoadingText();
    }, 3000);
  }

  updateLoadingText() {
    const mainTextElement = document.querySelector('.main-text');
    if (mainTextElement) {
      mainTextElement.textContent = this.messages[this.currentMessageIndex];
      this.currentMessageIndex = (this.currentMessageIndex + 1) % this.messages.length;
    }
  }

  async startBackendHealthCheck() {
    // Ensure we don't double up on /api/ - backendUrl should be base URL
    const baseUrl = this.backendUrl.replace(/\/api\/?$/, ''); // Remove trailing /api if present
    const healthCheckUrl = `${baseUrl}/api/health/`;
    const maxAttempts = 60; // 60 attempts = 5 minutes max (5 second intervals)
    let attempts = 0;

    this.checkInterval = setInterval(async () => {
      attempts++;
      
      // Declare timeoutId outside try-catch to ensure cleanup in all code paths
      let timeoutId = null;
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      
      try {
        // Use fetch with timeout
        if (controller) {
          timeoutId = setTimeout(() => controller.abort(), 3000);
        }
        
        const fetchOptions = { method: 'GET' };
        if (controller) {
          fetchOptions.signal = controller.signal;
        }
        
        const response = await fetch(healthCheckUrl, fetchOptions);
        
        // Clear timeout on successful fetch (before checking response)
        if (timeoutId) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
        
        if (response.ok) {
          // Backend is ready!
          this.onBackendReady();
          return;
        }
      } catch (error) {
        // Always clear timeout in catch block to prevent resource leak
        if (timeoutId) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
        
        // Backend not ready yet, continue checking
        if (error.name !== 'AbortError' && error.message) {
          // Only log non-abort errors
          if (attempts % 10 === 0) {
            console.log(`Backend health check attempt ${attempts}: ${error.message}`);
          }
        }
      }

      // Update progress based on attempts
      this.updateProgressFromAttempts(attempts, maxAttempts);

      // If max attempts reached, show error
      if (attempts >= maxAttempts) {
        this.showError('Backend connection timeout. Please ensure the backend server is running.');
        return;
      }
    }, 5000); // Check every 5 seconds
  }

  updateProgressFromAttempts(attempts, maxAttempts) {
    const progressFill = document.querySelector('.progress-fill');
    if (!progressFill) return;

    // Progress increases faster initially, then slower
    let progress = 0;
    if (attempts < 10) {
      progress = Math.min(50, (attempts / 10) * 50);
    } else if (attempts < 30) {
      progress = Math.min(85, 50 + ((attempts - 10) / 20) * 35);
    } else {
      progress = Math.min(95, 85 + ((attempts - 30) / 30) * 10);
    }

    progressFill.style.width = `${progress}%`;

    // Update hint text based on attempts
    const subText = document.querySelector('.sub-text');
    if (subText) {
      if (attempts > 40) {
        subText.textContent = 'Backend is taking longer than expected. Please check if the server is running...';
      } else if (attempts > 20) {
        subText.textContent = 'Still connecting to backend. This may take a moment...';
      } else if (attempts > 10) {
        subText.textContent = 'Connecting to backend services...';
      }
    }
  }

  onBackendReady() {
    const progressFill = document.querySelector('.progress-fill');
    const mainText = document.querySelector('.main-text');
    const subText = document.querySelector('.sub-text');

    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = null;
    }

    // Update UI to show success
    if (progressFill) {
      progressFill.style.width = '100%';
      progressFill.style.background = 'linear-gradient(90deg, #10b981, #059669)';
    }

    if (mainText) {
      mainText.textContent = 'Backend ready!';
    }

    if (subText) {
      subText.textContent = 'Loading application...';
    }

    // Notify main process that backend is ready (don't close window here)
    if (window.electronAPI && window.electronAPI.backendReady) {
      window.electronAPI.backendReady().then(() => {
        console.log('Backend ready signal sent to main process');
      }).catch(err => {
        console.error('Error sending backend ready signal:', err);
      });
    }
    // Main process will handle closing this window after creating main window
  }

  showError(message) {
    const mainText = document.querySelector('.main-text');
    const subText = document.querySelector('.sub-text');
    const progressFill = document.querySelector('.progress-fill');

    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = null;
    }

    if (mainText) mainText.textContent = 'Connection Failed';
    if (subText) subText.textContent = message || 'Please check if the backend server is running on ' + this.backendUrl;
    if (progressFill) {
      progressFill.style.background = '#ef4444';
      progressFill.style.width = '100%';
    }

    // Stop spinner animation
    const spinner = document.querySelector('.loading-spinner');
    if (spinner) {
      spinner.style.animation = 'none';
      spinner.style.opacity = '0.5';
    }
  }

  simulateProgress() {
    const progressFill = document.querySelector('.progress-fill');
    const subText = document.querySelector('.sub-text');

    if (!progressFill || !subText) return;

    let progress = 0;
    const updateProgress = () => {
      const elapsed = Date.now() - this.startTime;

      // Simulate initial progress (before backend check completes)
      if (elapsed < 5000) {
        progress = Math.min(20, (elapsed / 5000) * 20);
      } else {
        // Progress will be updated by backend health check
        return;
      }

      progressFill.style.width = `${progress}%`;
      requestAnimationFrame(updateProgress);
    };

    requestAnimationFrame(updateProgress);
  }
}

// Initialize loading manager
document.addEventListener('DOMContentLoaded', () => {
  new LoadingManager();
});

