/**
 * js/sample-data.js
 * Pre-loaded sample JEE Main (5 questions) and NEET (demo with Section A/B)
 * tests featuring crisp KaTeX LaTeX formulas, Numerical Value questions,
 * detailed solutions, and an embedded offline SVG circuit diagram.
 */
(function (global) {
  'use strict';

  const NTACBT = (global.NTACBT = global.NTACBT || {});

  // Simple offline SVG circuit diagram encoded as a data URI for Physics Q1
  const WHEATSTONE_SVG = encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 200" width="420" height="200">
      <rect width="420" height="200" rx="8" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.5"/>
      <!-- Wires -->
      <polyline points="40,100 100,100 165,45 255,45 320,100 380,100" fill="none" stroke="#1e293b" stroke-width="2.5"/>
      <polyline points="100,100 165,155 255,155 320,100" fill="none" stroke="#1e293b" stroke-width="2.5"/>
      <line x1="210" y1="45" x2="210" y2="155" stroke="#2563eb" stroke-width="2" stroke-dasharray="5,4"/>
      <!-- Resistors represented as crisp rectangles -->
      <rect x="135" y="34" width="48" height="22" rx="3" fill="#ffffff" stroke="#1e293b" stroke-width="2"/>
      <text x="159" y="50" text-anchor="middle" font-family="Arial,sans-serif" font-size="13" font-weight="bold" fill="#0f172a">4 Ω</text>
      <rect x="237" y="34" width="48" height="22" rx="3" fill="#ffffff" stroke="#1e293b" stroke-width="2"/>
      <text x="261" y="50" text-anchor="middle" font-family="Arial,sans-serif" font-size="13" font-weight="bold" fill="#0f172a">8 Ω</text>
      <rect x="135" y="144" width="48" height="22" rx="3" fill="#ffffff" stroke="#1e293b" stroke-width="2"/>
      <text x="159" y="160" text-anchor="middle" font-family="Arial,sans-serif" font-size="13" font-weight="bold" fill="#0f172a">6 Ω</text>
      <rect x="237" y="144" width="48" height="22" rx="3" fill="#ffffff" stroke="#1e293b" stroke-width="2"/>
      <text x="261" y="160" text-anchor="middle" font-family="Arial,sans-serif" font-size="13" font-weight="bold" fill="#0f172a">12 Ω</text>
      <!-- Center galvanometer/resistor -->
      <rect x="193" y="83" width="34" height="34" rx="17" fill="#eff6ff" stroke="#2563eb" stroke-width="2"/>
      <text x="210" y="105" text-anchor="middle" font-family="Arial,sans-serif" font-size="12" font-weight="bold" fill="#1d4ed8">10Ω</text>
      <!-- Terminal dots & labels -->
      <circle cx="40" cy="100" r="4.5" fill="#1e293b"/>
      <circle cx="380" cy="100" r="4.5" fill="#1e293b"/>
      <text x="26" y="105" text-anchor="middle" font-family="Arial,sans-serif" font-size="15" font-weight="bold" fill="#0f172a">A</text>
      <text x="394" y="105" text-anchor="middle" font-family="Arial,sans-serif" font-size="15" font-weight="bold" fill="#0f172a">B</text>
      <text x="210" y="187" text-anchor="middle" font-family="Arial,sans-serif" font-size="11" fill="#475569">Bridge Network Between Terminals A and B</text>
    </svg>
  `);

  function getSampleTests() {
    const now = Date.now();
    return [
      {
        id: 'demo_jee_main_5q',
        title: 'JEE Main 2026 — Demo Mock Test (5 Questions)',
        mode: 'JEE Main',
        subjects: ['Physics', 'Chemistry', 'Mathematics'],
        durationMinutes: 15,
        marking: {
          correct: 4,
          incorrect: 1,
          unattempted: 0
        },
        numericalNegative: true,
        enableSectionLogic: false,
        sectionBLimit: 0,
        createdAt: now - 3600 * 1000,
        updatedAt: now - 3600 * 1000,
        questions: [
          {
            id: 'q_jee_phy_1',
            subject: 'Physics',
            section: 'A',
            type: 'MCQ',
            text: 'In the Wheatstone bridge circuit shown below, what is the equivalent resistance $R_{AB}$ between terminals $A$ and $B$?',
            image: `data:image/svg+xml;charset=utf-8,${WHEATSTONE_SVG}`,
            options: ['$4.8\\,\\Omega$', '$7.2\\,\\Omega$', '$10.0\\,\\Omega$', '$12.0\\,\\Omega$'],
            correctAnswer: 'B',
            tolerance: 0,
            explanation:
              'Check the balance condition: $\\frac{P}{Q} = \\frac{4}{8} = \\frac{1}{2}$ and $\\frac{R}{S} = \\frac{6}{12} = \\frac{1}{2}$. Since $\\frac{P}{Q} = \\frac{R}{S}$, the bridge is balanced and no current flows through the central $10\\,\\Omega$ resistor.\n\nThus the upper branch is $4 + 8 = 12\\,\\Omega$ and the lower branch is $6 + 12 = 18\\,\\Omega$ in parallel:\n$$R_{AB} = \\frac{12 \\times 18}{12 + 18} = \\frac{216}{30} = 7.2\\,\\Omega$$'
          },
          {
            id: 'q_jee_phy_2',
            subject: 'Physics',
            section: 'B',
            type: 'Numerical',
            text: 'A particle moves along the $x$-axis such that its position varies with time as:\n$$x(t) = 3t^2 - 6t + 4$$\nwhere $x$ is in metres and $t$ is in seconds. Find the distance (in metres) travelled by the particle from $t = 0\\,\\text{s}$ to $t = 3\\,\\text{s}$.',
            image: '',
            options: ['', '', '', ''],
            correctAnswer: '15',
            tolerance: 0,
            explanation:
              'Velocity is $v(t) = \\frac{dx}{dt} = 6t - 6$. It vanishes at $t = 1\\,\\text{s}$, so the particle reverses direction at $t = 1\\,\\text{s}$.\n\nPositions:\n- $x(0) = 4\\,\\text{m}$\n- $x(1) = 3 - 6 + 4 = 1\\,\\text{m}$\n- $x(3) = 27 - 18 + 4 = 13\\,\\text{m}$\n\nTotal distance $= |x(1) - x(0)| + |x(3) - x(1)| = |1 - 4| + |13 - 1| = 3 + 12 = 15\\,\\text{m}$.'
          },
          {
            id: 'q_jee_chem_1',
            subject: 'Chemistry',
            section: 'A',
            type: 'MCQ',
            text: 'For an ideal gas undergoing a reversible isothermal expansion at temperature $T = 300\\,\\text{K}$, $2\\,\\text{mol}$ of the gas expands from $V_1 = 2\\,\\text{L}$ to $V_2 = 20\\,\\text{L}$. Given $R = 8.314\\,\\text{J mol}^{-1}\\text{K}^{-1}$ and $\\ln 10 \\approx 2.303$, the work done by the gas is closest to:',
            image: '',
            options: ['$5.74\\,\\text{kJ}$', '$11.49\\,\\text{kJ}$', '$2.30\\,\\text{kJ}$', '$22.98\\,\\text{kJ}$'],
            correctAnswer: 'B',
            tolerance: 0,
            explanation:
              'For a reversible isothermal expansion of an ideal gas:\n$$W = nRT \\ln\\left(\\frac{V_2}{V_1}\\right)$$\nSubstitute the given values:\n$$W = 2 \\times 8.314 \\times 300 \\times \\ln\\left(\\frac{20}{2}\\right) = 4988.4 \\times 2.303 \\approx 11488\\,\\text{J} \\approx 11.49\\,\\text{kJ}$$'
          },
          {
            id: 'q_jee_math_1',
            subject: 'Mathematics',
            section: 'A',
            type: 'MCQ',
            text: 'The value of the definite integral\n$$I = \\int_{0}^{\\pi/2} \\frac{\\sin^{3} x}{\\sin^{3} x + \\cos^{3} x}\\,dx$$\nis equal to:',
            image: '',
            options: ['$\\dfrac{\\pi}{2}$', '$\\dfrac{\\pi}{3}$', '$\\dfrac{\\pi}{4}$', '$\\dfrac{\\pi}{6}$'],
            correctAnswer: 'C',
            tolerance: 0,
            explanation:
              'Using King\'s property $\\int_0^a f(x)\\,dx = \\int_0^a f(a-x)\\,dx$:\n$$I = \\int_{0}^{\\pi/2} \\frac{\\cos^{3} x}{\\cos^{3} x + \\sin^{3} x}\\,dx$$\nAdding both expressions:\n$$2I = \\int_{0}^{\\pi/2} 1\\,dx = \\frac{\\pi}{2} \\implies I = \\frac{\\pi}{4}$$'
          },
          {
            id: 'q_jee_math_2',
            subject: 'Mathematics',
            section: 'B',
            type: 'Numerical',
            text: 'Evaluate the limit:\n$$L = \\lim_{x \\to 0} \\frac{\\sin(6x) - 6x + 36x^3}{x^3}$$\nEnter the exact integer value of $L$.',
            image: '',
            options: ['', '', '', ''],
            correctAnswer: '0',
            tolerance: 0,
            explanation:
              'Using the Maclaurin expansion $\\sin u = u - \\frac{u^3}{6} + O(u^5)$ with $u = 6x$:\n$$\\sin(6x) = 6x - \\frac{(6x)^3}{6} + O(x^5) = 6x - 36x^3 + O(x^5)$$\nTherefore:\n$$L = \\lim_{x \\to 0} \\frac{(6x - 36x^3 + O(x^5)) - 6x + 36x^3}{x^3} = \\lim_{x \\to 0} O(x^2) = 0$$'
          }
        ]
      },
      {
        id: 'demo_neet_mini',
        title: 'NEET UG — Quick Mini Mock (Section A & B Demo)',
        mode: 'NEET',
        subjects: ['Physics', 'Chemistry', 'Botany', 'Zoology'],
        durationMinutes: 12,
        marking: {
          correct: 4,
          incorrect: 1,
          unattempted: 0
        },
        numericalNegative: false,
        enableSectionLogic: true,
        sectionBLimit: 1,
        createdAt: now - 7200 * 1000,
        updatedAt: now - 7200 * 1000,
        questions: [
          {
            id: 'q_neet_phy_1',
            subject: 'Physics',
            section: 'A',
            type: 'MCQ',
            text: 'The dimensions of Planck\'s constant $h$ are identical to those of:',
            image: '',
            options: ['Linear momentum', 'Angular momentum', 'Torque', 'Power'],
            correctAnswer: 'B',
            tolerance: 0,
            explanation:
              'From $E = h\\nu$, we have $[h] = \\frac{[E]}{[\\nu]} = \\frac{ML^2T^{-2}}{T^{-1}} = ML^2T^{-1}$, which matches angular momentum $L = r \\times p = ML^2T^{-1}$.'
          },
          {
            id: 'q_neet_chem_1',
            subject: 'Chemistry',
            section: 'A',
            type: 'MCQ',
            text: 'What is the pH of a $10^{-3}\\,\\text{M}$ aqueous solution of $\\text{HCl}$ at $25^\\circ\\text{C}$?',
            image: '',
            options: ['$1$', '$2$', '$3$', '$11$'],
            correctAnswer: 'C',
            tolerance: 0,
            explanation: 'Since $\\text{HCl}$ is a strong monoprotic acid, $[H^+] = 10^{-3}\\,\\text{M}$, so $\\text{pH} = -\\log_{10}(10^{-3}) = 3$.'
          },
          {
            id: 'q_neet_bot_1',
            subject: 'Botany',
            section: 'A',
            type: 'MCQ',
            text: 'During photosynthesis in $C_4$ plants, the first stable product of $\\text{CO}_2$ fixation in mesophyll cells is:',
            image: '',
            options: ['3-Phosphoglyceric acid (PGA)', 'Oxaloacetic acid (OAA)', 'Ribulose-1,5-bisphosphate (RuBP)', 'Malic acid'],
            correctAnswer: 'B',
            tolerance: 0,
            explanation: 'In $C_4$ plants, PEP carboxylase fixes $\\text{CO}_2$ with phosphoenolpyruvate (PEP) to form the 4-carbon compound oxaloacetic acid (OAA).'
          },
          {
            id: 'q_neet_zoo_1',
            subject: 'Zoology',
            section: 'B',
            type: 'MCQ',
            text: '[Section B — Optional] Which chamber of the human heart pumps oxygenated blood into the systemic aorta?',
            image: '',
            options: ['Right atrium', 'Left atrium', 'Right ventricle', 'Left ventricle'],
            correctAnswer: 'D',
            tolerance: 0,
            explanation: 'The left ventricle has the thickest muscular wall and pumps oxygenated blood into the aorta for systemic circulation.'
          },
          {
            id: 'q_neet_zoo_2',
            subject: 'Zoology',
            section: 'B',
            type: 'MCQ',
            text: '[Section B — Optional] The functional unit of contraction in a striated muscle fibre is called:',
            image: '',
            options: ['Sarcomere', 'Myofibril', 'Sarcolemma', 'Fascicle'],
            correctAnswer: 'A',
            tolerance: 0,
            explanation: 'The portion of the myofibril between two successive Z-lines is the sarcomere, the functional unit of contraction.'
          }
        ]
      }
    ];
  }

  NTACBT.getSampleTests = getSampleTests;
})(window);
