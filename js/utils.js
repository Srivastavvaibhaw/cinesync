// Utility functions for the CineSync application
class Utils {
    // Generate random room codes
    static generateRoomCode(length = 6) {
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
        let result = '';
        for (let i = 0; i < length; i++) {
            result += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return result;
    }

  static isFirebaseReady() {
        // Use window.db to check global availability
        return typeof window.db !== 'undefined';
    }
    
    // Generate UUID for user IDs
    static generateUUID() {
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
            const r = Math.random() * 16 | 0;
            const v = c == 'x' ? r : (r & 0x3 | 0x8);
            return v.toString(16);
        });
    }
    
    // Format time for display
    static formatTime(seconds) {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    
    // Get user initials for avatars
    static getInitials(name) {
        if (!name) return '?';
        const names = name.trim().split(' ');
        if (names.length === 1) return names[0].charAt(0).toUpperCase();
        return (names[0].charAt(0) + names[names.length - 1].charAt(0)).toUpperCase();
    }
    
    // Generate avatar colors
    static getAvatarColor(name) {
        if (!name) return '#6366f1';
        const colors = [
            '#6366f1', '#ec4899', '#10b981', '#f59e0b',
            '#ef4444', '#8b5cf6', '#06b6d4', '#84cc16'
        ];
        let hash = 0;
        for (let i = 0; i < name.length; i++) {
            hash = name.charCodeAt(i) + ((hash << 5) - hash);
        }
        return colors[Math.abs(hash) % colors.length];
    }
    
    // Copy text to clipboard
    static async copyToClipboard(text) {
        try {
            if (navigator.clipboard) {
                await navigator.clipboard.writeText(text);
                return true;
            } else {
                // Fallback for older browsers
                const textArea = document.createElement('textarea');
                textArea.value = text;
                textArea.style.position = 'fixed';
                textArea.style.opacity = '0';
                document.body.appendChild(textArea);
                textArea.select();
                document.execCommand('copy');
                document.body.removeChild(textArea);
                return true;
            }
        } catch (err) {
            console.error('Failed to copy text:', err);
            return false;
        }
    }
    
    // Show toast notification
    static showToast(message, type = 'info', duration = 5000) {
        const container = document.getElementById('toastContainer') || this.createToastContainer();
        
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.innerHTML = `
            <div class="toast-content">
                <i class="fas ${this.getToastIcon(type)}"></i>
                <span>${message}</span>
            </div>
        `;
        
        container.appendChild(toast);
        
        // Trigger animation
        setTimeout(() => toast.classList.add('show'), 100);
        
        // Auto remove
        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => {
                if (toast.parentNode) {
                    toast.parentNode.removeChild(toast);
                }
            }, 300);
        }, duration);
        
        return toast;
    }
    
    static createToastContainer() {
        const container = document.createElement('div');
        container.id = 'toastContainer';
        container.className = 'toast-container';
        document.body.appendChild(container);
        return container;
    }
    
    static getToastIcon(type) {
        const icons = {
            success: 'fa-check-circle',
            error: 'fa-exclamation-circle',
            warning: 'fa-exclamation-triangle',
            info: 'fa-info-circle'
        };
        return icons[type] || icons.info;
    }
    
    // Debounce function
    static debounce(func, delay) {
        let timeoutId;
        return function(...args) {
            clearTimeout(timeoutId);
            timeoutId = setTimeout(() => func.apply(this, args), delay);
        };
    }
    
    // Throttle function
    static throttle(func, delay) {
        let timeoutId;
        let lastExecTime = 0;
        return function(...args) {
            const currentTime = Date.now();
            
            if (currentTime - lastExecTime > delay) {
                func.apply(this, args);
                lastExecTime = currentTime;
            } else {
                clearTimeout(timeoutId);
                timeoutId = setTimeout(() => {
                    func.apply(this, args);
                    lastExecTime = Date.now();
                }, delay - (currentTime - lastExecTime));
            }
        };
    }
    
    // Validate room code format
    static isValidRoomCode(code) {
        return /^[A-Z0-9]{6}$/.test(code);
    }
    
    // Get room URL from code
    static getRoomUrl(roomCode) {
        return `${window.location.origin}/room.html?code=${roomCode}`;
    }
    
    // Parse URL parameters
    static getUrlParams() {
        const params = {};
        const urlParams = new URLSearchParams(window.location.search);
        for (const [key, value] of urlParams) {
            params[key] = value;
        }
        return params;
    }
    
    // Local storage helpers
    static saveToStorage(key, data) {
        try {
            localStorage.setItem(key, JSON.stringify(data));
            return true;
        } catch (error) {
            console.error('Failed to save to storage:', error);
            return false;
        }
    }
    
    static loadFromStorage(key) {
        try {
            const data = localStorage.getItem(key);
            return data ? JSON.parse(data) : null;
        } catch (error) {
            console.error('Failed to load from storage:', error);
            return null;
        }
    }

  // 🚀 Corrected Method
    static async createRoomInFirebase(roomCode, roomData) {
        if (!Utils.isFirebaseReady()) {
            console.error("Firebase is not initialized.");
            return false;
        }
        
        // Use the globally available 'db' (window.db)
        try {
            const roomRef = window.db.ref('rooms/' + roomCode); // or just db.ref
            await roomRef.set(roomData);
            return true;
        } catch (error) {
            console.error("Firebase write error:", error);
            return false;
        }
    }
    
      // 🚀 CRITICAL FIX: Add or correct this entire method
    static async checkRoomInFirebase(roomCode) {
        if (!Utils.isFirebaseReady()) {
            console.error("Firebase is not initialized for checking room.");
            // If Firebase isn't ready, we must throw an error or return null 
            // to stop joinFromModal from proceeding.
            return null; 
        }

        try {
            // Access the globally available 'db' (window.db)
            const roomRef = window.db.ref('rooms/' + roomCode);
            
            // Use .once('value') to get the data snapshot
            const snapshot = await roomRef.once('value');
            
            // .val() returns the data (or null if the room code doesn't exist)
            return snapshot.val(); 
            
        } catch (error) {
            console.error("Firebase room check error:", error);
            return null;
        }
    }
    
  
    // 🗑️ OPTIONAL: Remove room data from Firebase (for host cleanup)
    static async removeRoomFromFirebase(roomCode) {
        if (!Utils.isFirebaseReady()) {
            return false;
        }
        await db.ref('rooms/' + roomCode).remove();
        return true;
    }

    
    static removeFromStorage(key) {
        try {
            localStorage.removeItem(key);
            return true;
        } catch (error) {
            console.error('Failed to remove from storage:', error);
            return false;
        }
    }
    
    // Device detection
    static isMobile() {
        return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
    }
    
    static isIOS() {
        return /iPad|iPhone|iPod/.test(navigator.userAgent);
    }
    
    // Screen sharing support detection
    static isScreenSharingSupported() {
        return navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia;
    }
    
    // WebRTC support detection
    static isWebRTCSupported() {
        return !!(window.RTCPeerConnection || window.webkitRTCPeerConnection || window.mozRTCPeerConnection);
    }
    
    // Loading overlay helpers
    static showLoading(message = 'Loading...') {
        let overlay = document.getElementById('loadingSpinner') || document.getElementById('roomLoadingOverlay');
        
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'loadingSpinner';
            overlay.className = 'loading-overlay';
            overlay.innerHTML = `
                <div class="spinner">
                    <div class="bounce1"></div>
                    <div class="bounce2"></div>
                    <div class="bounce3"></div>
                </div>
                <p>${message}</p>
            `;
            document.body.appendChild(overlay);
        }
        
        const messageEl = overlay.querySelector('p');
        if (messageEl) messageEl.textContent = message;
        
        overlay.classList.add('active');
        return overlay;
    }
    
    static hideLoading() {
        const overlay = document.getElementById('loadingSpinner') || document.getElementById('roomLoadingOverlay');
        if (overlay) {
            overlay.classList.remove('active');
        }
    }
    
    // Modal helpers
    static showModal(modalId) {
        const modal = document.getElementById(modalId);
        if (modal) {
            modal.style.display = 'flex';
            setTimeout(() => modal.classList.add('active'), 10);
        }
    }
    
    static hideModal(modalId) {
        const modal = document.getElementById(modalId);
        if (modal) {
            modal.classList.remove('active');
            setTimeout(() => modal.style.display = 'none', 300);
        }
    }
    
    // Social sharing helpers
    static shareOnWhatsApp(text, url) {
        const message = encodeURIComponent(`${text} ${url}`);
        window.open(`https://wa.me/?text=${message}`, '_blank');
    }
    
    static shareOnTelegram(text, url) {
        const message = encodeURIComponent(`${text} ${url}`);
        window.open(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`, '_blank');
    }
    
    static shareViaEmail(subject, text, url) {
        const body = encodeURIComponent(`${text}\n\n${url}`);
        const subjectEncoded = encodeURIComponent(subject);
        window.open(`mailto:?subject=${subjectEncoded}&body=${body}`, '_blank');
    }
    
    // Performance monitoring
    static logPerformance(action, startTime) {
        const endTime = performance.now();
        const duration = endTime - startTime;
        console.log(`${action} took ${duration.toFixed(2)}ms`);
        return duration;
    }
}

// Export for use in other files
if (typeof module !== 'undefined' && module.exports) {
    module.exports = Utils;
}
