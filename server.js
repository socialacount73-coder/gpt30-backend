const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
require('dotenv').config();

const app = express();
app.use(express.json());
app.use(cors());

// ── MONGODB CONNECT ──
mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log('✅ MongoDB Connected'))
  .catch(err => console.log('❌ MongoDB Error:', err));

// ── MODELS ──
const UserSchema = new mongoose.Schema({
  name: String,
  email: { type: String, unique: true },
  password: String,
  phone: String,
  uid: String,
  referralCode: String,
  referredBy: String,
  wallet: { type: Number, default: 0 },
  totalEarned: { type: Number, default: 0 },
  refEarned: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now }
});

const InvestmentSchema = new mongoose.Schema({
  userId: String,
  plan: String,
  amount: Number,
  daily: Number,
  days: Number,
  claimed: { type: Number, default: 0 },
  earnedAmt: { type: Number, default: 0 },
  status: { type: String, default: 'pending' },
  nextClaim: Date,
  createdAt: { type: Date, default: Date.now }
});

const DepositSchema = new mongoose.Schema({
  userId: String,
  amount: Number,
  plan: String,
  status: { type: String, default: 'pending' },
  createdAt: { type: Date, default: Date.now }
});

const WithdrawalSchema = new mongoose.Schema({
  userId: String,
  amount: Number,
  address: String,
  status: { type: String, default: 'pending' },
  createdAt: { type: Date, default: Date.now }
});

const User = mongoose.model('User', UserSchema);
const Investment = mongoose.model('Investment', InvestmentSchema);
const Deposit = mongoose.model('Deposit', DepositSchema);
const Withdrawal = mongoose.model('Withdrawal', WithdrawalSchema);

// ── MIDDLEWARE ──
const auth = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'No token' });
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.userId = decoded.userId;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
};

// ── GENERATE UID ──
const genUID = () => 'GPT' + Math.floor(10000 + Math.random() * 90000);
const genRef = (uid) => 'GPT30' + uid.slice(-5);

// ── ROUTES ──

// Health check
app.get('/', (req, res) => res.json({ status: '✅ GPT30 Backend Running' }));

// REGISTER
app.post('/api/register', async (req, res) => {
  try {
    const { name, email, password, phone, referralCode } = req.body;
    if (!name || !email || !password) return res.status(400).json({ error: 'All fields required' });

    const exists = await User.findOne({ email });
    if (exists) return res.status(400).json({ error: 'Email already registered' });

    const hashed = await bcrypt.hash(password, 10);
    const uid = genUID();
    const myRefCode = genRef(uid);

    const user = new User({
      name, email, password: hashed, phone,
      uid, referralCode: myRefCode,
      referredBy: referralCode || null
    });
    await user.save();

    const token = jwt.sign({ userId: user._id }, process.env.JWT_SECRET, { expiresIn: '30d' });
    res.json({ token, user: { name, email, uid, referralCode: myRefCode, wallet: 0, totalEarned: 0 } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// LOGIN
app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ error: 'User not found' });

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return res.status(400).json({ error: 'Wrong password' });

    const token = jwt.sign({ userId: user._id }, process.env.JWT_SECRET, { expiresIn: '30d' });
    res.json({ token, user: { name: user.name, email, uid: user.uid, referralCode: user.referralCode, wallet: user.wallet, totalEarned: user.totalEarned } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET PROFILE
app.get('/api/profile', auth, async (req, res) => {
  try {
    const user = await User.findById(req.userId).select('-password');
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// UPDATE PROFILE
app.put('/api/profile', auth, async (req, res) => {
  try {
    const { name, phone } = req.body;
    await User.findByIdAndUpdate(req.userId, { name, phone });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// SUBMIT DEPOSIT
app.post('/api/deposit', auth, async (req, res) => {
  try {
    const { amount, plan } = req.body;
    const deposit = new Deposit({ userId: req.userId, amount, plan });
    await deposit.save();
    res.json({ success: true, deposit });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET DEPOSITS
app.get('/api/deposits', auth, async (req, res) => {
  try {
    const deposits = await Deposit.find({ userId: req.userId }).sort({ createdAt: -1 });
    res.json(deposits);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// SUBMIT WITHDRAWAL
app.post('/api/withdraw', auth, async (req, res) => {
  try {
    const { amount, address } = req.body;
    const user = await User.findById(req.userId);
    if (user.wallet < amount) return res.status(400).json({ error: 'Insufficient balance' });
    user.wallet -= amount;
    await user.save();
    const w = new Withdrawal({ userId: req.userId, amount, address });
    await w.save();
    res.json({ success: true, wallet: user.wallet });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET WITHDRAWALS
app.get('/api/withdrawals', auth, async (req, res) => {
  try {
    const withdrawals = await Withdrawal.find({ userId: req.userId }).sort({ createdAt: -1 });
    res.json(withdrawals);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET INVESTMENTS
app.get('/api/investments', auth, async (req, res) => {
  try {
    const investments = await Investment.find({ userId: req.userId, status: 'active' });
    res.json(investments);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// CLAIM REWARD
app.post('/api/claim/:id', auth, async (req, res) => {
  try {
    const inv = await Investment.findOne({ _id: req.params.id, userId: req.userId });
    if (!inv) return res.status(404).json({ error: 'Investment not found' });
    if (new Date() < new Date(inv.nextClaim)) return res.status(400).json({ error: 'Not ready yet' });
    if (inv.claimed >= inv.days) return res.status(400).json({ error: 'Plan completed' });

    inv.earnedAmt += inv.daily;
    inv.claimed += 1;
    inv.nextClaim = new Date(Date.now() + 86400000);
    if (inv.claimed >= inv.days) inv.status = 'completed';
    await inv.save();

    const user = await User.findById(req.userId);
    user.wallet += inv.daily;
    user.totalEarned += inv.daily;
    await user.save();

    // L1 referral commission (15%)
    const referrer = await User.findOne({ referralCode: user.referredBy });
    if (referrer) {
      referrer.wallet += inv.daily * 0.15;
      referrer.totalEarned += inv.daily * 0.15;
      referrer.refEarned += inv.daily * 0.15;
      await referrer.save();

      // L2 commission (5%)
      const referrer2 = await User.findOne({ referralCode: referrer.referredBy });
      if (referrer2) {
        referrer2.wallet += inv.daily * 0.05;
        referrer2.totalEarned += inv.daily * 0.05;
        referrer2.refEarned += inv.daily * 0.05;
        await referrer2.save();
      }
    }

    res.json({ success: true, wallet: user.wallet, earned: inv.earnedAmt });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET REFERRALS
app.get('/api/referrals', auth, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    const l1 = await User.find({ referredBy: user.referralCode }).select('name uid createdAt');
    res.json({ l1, refEarned: user.refEarned });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── ADMIN ROUTES ──
const adminAuth = (req, res, next) => {
  const key = req.headers['admin-key'];
  if (key !== process.env.ADMIN_KEY) return res.status(401).json({ error: 'Unauthorized' });
  next();
};

// Admin: Get all deposits
app.get('/api/admin/deposits', adminAuth, async (req, res) => {
  const deposits = await Deposit.find().sort({ createdAt: -1 });
  res.json(deposits);
});

// Admin: Approve deposit
app.post('/api/admin/deposit/:id/approve', adminAuth, async (req, res) => {
  try {
    const dep = await Deposit.findById(req.params.id);
    dep.status = 'approved';
    await dep.save();

    const PLANS = {
      'STARTER':{daily:1.6},'BASIC':{daily:3.2},'SILVER':{daily:6.4},
      'GOLD':{daily:9.6},'PLATINUM':{daily:12.8},'ELITE':{daily:16}
    };
    const plan = PLANS[dep.plan];
    if (plan) {
      const inv = new Investment({
        userId: dep.userId, plan: dep.plan, amount: dep.amount,
        daily: plan.daily, days: 60, status: 'active',
        nextClaim: new Date(Date.now() + 86400000)
      });
      await inv.save();
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Reject deposit
app.post('/api/admin/deposit/:id/reject', adminAuth, async (req, res) => {
  const dep = await Deposit.findById(req.params.id);
  dep.status = 'rejected';
  await dep.save();
  res.json({ success: true });
});

// Admin: Get all withdrawals
app.get('/api/admin/withdrawals', adminAuth, async (req, res) => {
  const withdrawals = await Withdrawal.find().sort({ createdAt: -1 });
  res.json(withdrawals);
});

// Admin: Approve withdrawal
app.post('/api/admin/withdrawal/:id/approve', adminAuth, async (req, res) => {
  const w = await Withdrawal.findById(req.params.id);
  w.status = 'approved';
  await w.save();
  res.json({ success: true });
});

// Admin: Get all users
app.get('/api/admin/users', adminAuth, async (req, res) => {
  const users = await User.find().select('-password').sort({ createdAt: -1 });
  res.json(users);
});

// Admin: Get stats
app.get('/api/admin/stats', adminAuth, async (req, res) => {
  const users = await User.countDocuments();
  const deposits = await Deposit.find();
  const withdrawals = await Withdrawal.find();
  const pending = deposits.filter(d=>d.status==='pending').length + withdrawals.filter(w=>w.status==='pending').length;
  res.json({
    users,
    totalDeposits: deposits.reduce((a,d)=>a+d.amount,0),
    totalWithdrawals: withdrawals.reduce((a,w)=>a+w.amount,0),
    pending
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🚀 GPT30 Server running on port ${PORT}`));
