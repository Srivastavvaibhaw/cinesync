class CineSyncApp {
    constructor() {
        this.currentModal = null;
        this.isCreatingRoom = false;
        
        this.init();
    }
    
    init() {
        this.setupEventListeners();
        this.checkBrowserSupport();
        this.loadUserPreferences();
    }
    
    setupEventListeners() {
        // Main action buttons
        document.getElementById('createInstantBtn')?.addEventListener('click', () => this.showCreateModal());
        document.getElementById('joinRoomBtn')?.addEventListener('click', () => this.showJoinModal());
        
        // Option cards
        document.getElementById('instantCard')?.addEventListener('click', () => this.showCreateModal());
        document.getElementById('scheduleCard')?.addEventListener('click', () => this.redirectToSchedule());
        document.getElementById('joinCard')?.addEventListener('click', () => this.showJoinModal());
        
        // Room code input in join card
        const roomCodeInput = document.getElementById('roomCodeInput');
        const joinWithCodeBtn = document.getElementById('joinWithCodeBtn');
        
        roomCodeInput?.addEventListener('input', (e) => {
            e.target.value = e.target.value.toUpperCase();
            const isValid = Utils.isValidRoomCode(e.target.value);
            joinWithCodeBtn.disabled = !isValid;
            joinWithCodeBtn.style.opacity = isValid ? '1' : '0.5';
        });
        
        roomCodeInput?.addEventListener('keypress', (e) => {
            if (e.key === 'Enter' && Utils.isValidRoomCode(e.target.value)) {
                this.joinWithCode(e.target.value);
            }
        });
        
        joinWithCodeBtn?.addEventListener('click', () => {
            const code = roomCodeInput?.value;
            if (code && Utils.isValidRoomCode(code)) {
                this.joinWithCode(code);
            }
        });
        
        // Quick access modal
        document.getElementById('closeModal')?.addEventListener('click', () => this.hideCurrentModal());
        document.getElementById('cancelSetup')?.addEventListener('click', () => this.hideCurrentModal());
        document.getElementById('createRoomBtn')?.addEventListener('click', () => this.createInstantRoom());
        
        // Join modal
        document.getElementById('closeJoinModal')?.addEventListener('click', () => this.hideCurrentModal());
        document.getElementById('cancelJoin')?.addEventListener('click', () => this.hideCurrentModal());
        document.getElementById('joinRoomConfirm')?.addEventListener('click', () => this.joinFromModal());
        
        // Close modals on background click
        document.addEventListener('click', (e) => {
            if (e.target.classList.contains('modal')) {
                this.hideCurrentModal();
            }
        });
        
        // Smooth scrolling for navigation
        document.querySelectorAll('a[href^="#"]').forEach(anchor => {
            anchor.addEventListener('click', (e) => {
                e.preventDefault();
                const target = document.querySelector(anchor.getAttribute('href'));
                if (target) {
                    target.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start'
                    });
                }
            });
        });
        
        // Add animation to feature cards
        this.setupIntersectionObserver();
    }
    
    checkBrowserSupport() {
        const issues = [];
        
        if (!Utils.isWebRTCSupported()) {
            issues.push('WebRTC is not supported in this browser');
        }
        
        if (!Utils.isScreenSharingSupported()) {
            issues.push('Screen sharing is not supported in this browser');
        }
        
        if (!window.WebSocket) {
            issues.push('WebSocket is not supported in this browser');
        }
        
        if (issues.length > 0) {
            const message = `Some features may not work properly:\n• ${issues.join('\n• ')}\n\nFor best experience, use Chrome, Edge, or Firefox.`;
            Utils.showToast(message, 'warning', 8000);
        }
        
        // Show additional info for mobile users
        if (Utils.isMobile()) {
            Utils.showToast('Mobile devices have limited screen sharing capabilities. Host features work best on desktop.', 'info', 6000);
        }
    }
    
    loadUserPreferences() {
        const savedName = Utils.loadFromStorage('lastUserName');
        if (savedName) {
            const hostNameInput = document.getElementById('hostName');
            const guestNameInput = document.getElementById('guestName');
            
            if (hostNameInput) hostNameInput.value = savedName;
            if (guestNameInput) guestNameInput.value = savedName;
        }
    }
    
    showCreateModal() {
        Utils.showModal('quickAccessModal');
        this.currentModal = 'quickAccessModal';
        
        // Focus on name input
        setTimeout(() => {
            document.getElementById('hostName')?.focus();
        }, 100);
    }
    
    showJoinModal() {
        Utils.showModal('joinModal');
        this.currentModal = 'joinModal';
        
        // Focus on name input
        setTimeout(() => {
            document.getElementById('guestName')?.focus();
        }, 100);
    }
    
    hideCurrentModal() {
        if (this.currentModal) {
            Utils.hideModal(this.currentModal);
            this.currentModal = null;
        }
    }
    
    async createInstantRoom() {
        if (this.isCreatingRoom) return;
        
        const hostName = document.getElementById('hostName')?.value.trim();
        const roomName = document.getElementById('roomName')?.value.trim();
        const privateRoom = document.getElementById('privateRoom')?.checked;
        
        if (!hostName) {
            Utils.showToast('Please enter your display name', 'error');
            document.getElementById('hostName')?.focus();
            return;
        }
        
        this.isCreatingRoom = true;
        Utils.showLoading('Creating your movie room...');
        
        try {
            // Save user name for future use
            Utils.saveToStorage('lastUserName', hostName);
            
            // Generate room code
            const roomCode = Utils.generateRoomCode();
            
            // Save room data to storage (in real app, this would be sent to server)
            const roomData = {
                code: roomCode,
                name: roomName || 'Movie Room',
                host: hostName,
                private: privateRoom,
                created: new Date().toISOString(),
                participants: []
            };
            
            Utils.saveToStorage(`room_${roomCode}`, roomData);
            
            // Simulate API delay
            await new Promise(resolve => setTimeout(resolve, 1500));
            
            // Redirect to room
            const roomUrl = `room.html?code=${roomCode}&role=host&name=${encodeURIComponent(hostName)}`;
            window.location.href = roomUrl;
            
        } catch (error) {
            console.error('Error creating room:', error);
            Utils.showToast('Failed to create room. Please try again.', 'error');
        } finally {
            this.isCreatingRoom = false;
            Utils.hideLoading();
        }
    }


     // 🚀 MODIFIED: Create Room logic now uses Firebase
    async createInstantRoom() {
        if (this.isCreatingRoom) return;
        
        const hostName = document.getElementById('hostName')?.value.trim();
        const roomName = document.getElementById('roomName')?.value.trim();
        const privateRoom = document.getElementById('privateRoom')?.checked;
        
        if (!hostName) {
            Utils.showToast('Please enter your display name', 'error');
            document.getElementById('hostName')?.focus();
            return;
        }
        
        this.isCreatingRoom = true;
        Utils.showLoading('Creating your Firebase-backed room...');
        
        try {
            Utils.saveToStorage('lastUserName', hostName);
            
            // Generate room code and create the initial room data
            const roomCode = Utils.generateRoomCode();
            const roomData = {
                host: hostName,
                name: roomName || 'Movie Room',
                private: privateRoom,
                created: new Date().toISOString(),
                status: 'waiting' // New field to show status
            };
            
            // ✅ CRITICAL CHANGE: Write the room data to Firebase
            const success = await Utils.createRoomInFirebase(roomCode, roomData);
            
            if (!success) {
                throw new Error("Failed to register room on Firebase.");
            }

            // Simulate slight delay before redirect
            await new Promise(resolve => setTimeout(resolve, 500));
            
            // Redirect to room
            const roomUrl = `room.html?code=${roomCode}&role=host&name=${encodeURIComponent(hostName)}`;
            window.location.href = roomUrl;
            
        } catch (error) {
            console.error('Error creating Firebase room:', error);
            Utils.showToast('Failed to create room. Firebase error.', 'error');
        } finally {
            this.isCreatingRoom = false;
            Utils.hideLoading();
        }
    }


     async validateJoinCode(roomCode) {
        // Simple check to ensure we don't proceed with join if Firebase lookup is slow
        document.getElementById('joinRoomConfirm').disabled = true;
        
        const roomData = await Utils.checkRoomInFirebase(roomCode);
        
        if (!roomData) {
            Utils.showToast('Room not found in database.', 'error', 3000);
            return;
        }
        
        document.getElementById('joinRoomConfirm').disabled = false;
        Utils.showToast('Room found. Enter your name to join.', 'info', 2000);
    }


    joinWithCode(roomCode) {
        if (!Utils.isValidRoomCode(roomCode)) {
            Utils.showToast('Please enter a valid 6-character room code', 'error');
            return;
        }
        

        // // Check if room exists (in real app, this would be a server call)
        // const roomData = Utils.loadFromStorage(`room_${roomCode}`);
        // if (!roomData) {
        //     Utils.showToast('Room not found. Please check the room code.', 'error');
        //     return;
        // }
        
        this.showJoinModal();
        document.getElementById('joinRoomCode').value = roomCode;
         // Trigger validation right after showing modal (optional: for immediate visual feedback)
        this.validateJoinCode(roomCode);
    }
    
    async joinFromModal() {
        const guestName = document.getElementById('guestName')?.value.trim();
        const roomCode = document.getElementById('joinRoomCode')?.value.trim();
        
        if (!guestName) {
            Utils.showToast('Please enter your display name', 'error');
            document.getElementById('guestName')?.focus();
            return;
        }
        
        if (!Utils.isValidRoomCode(roomCode)) {
            Utils.showToast('Please enter a valid room code', 'error');
            document.getElementById('joinRoomCode')?.focus();
            return;
        }
        
        Utils.showLoading('Joining room...');
            Utils.showLoading('Checking database and joining room...');

        
        try {
            // Save user name for future use
            Utils.saveToStorage('lastUserName', guestName);
            
            // // Check if room exists
            // const roomData = Utils.loadFromStorage(`room_${roomCode}`);
            // if (!roomData) {
            //     Utils.showToast('Room not found. Please check the room code.', 'error');
            //     return;
            // }

               // ✅ CRITICAL CHANGE: Check if room exists in Firebase
            const roomData = await Utils.checkRoomInFirebase(roomCode);
            if (!roomData) {
                Utils.showToast('Room not found in database. Check the code.', 'error');
                return;
            }


            // Room exists in Firebase, proceed to WebSockets connection
            await new Promise(resolve => setTimeout(resolve, 500));



            // Simulate API delay
            // await new Promise(resolve => setTimeout(resolve, 1000));
            
            // Redirect to room
            const roomUrl = `room.html?code=${roomCode}&role=guest&name=${encodeURIComponent(guestName)}`;
            window.location.href = roomUrl;
            
        } catch (error) {
            console.error('Error joining room:', error);
            Utils.showToast('Failed to join room. Please try again.', 'error');
        } finally {
            Utils.hideLoading();
        }
    }
    
    redirectToSchedule() {
        Utils.showToast('Schedule feature coming soon!', 'info');
        // In a real app, this would redirect to schedule.html
        // window.location.href = 'schedule.html';
    }
    
    setupIntersectionObserver() {
        const observerOptions = {
            threshold: 0.1,
            rootMargin: '0px 0px -50px 0px'
        };
        
        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.style.animation = 'fadeInUp 0.6s ease forwards';
                }
            });
        }, observerOptions);
        
        // Observe feature items
        document.querySelectorAll('.feature-item, .option-card').forEach(item => {
            item.style.opacity = '0';
            item.style.transform = 'translateY(30px)';
            observer.observe(item);
        });
    }
}

// Initialize app when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new CineSyncApp();
});

// Add CSS animation for fade in effect
const style = document.createElement('style');
style.textContent = `
    @keyframes fadeInUp {
        from {
            opacity: 0;
            transform: translateY(30px);
        }
        to {
            opacity: 1;
            transform: translateY(0);
        }
    }
`;
document.head.appendChild(style);
