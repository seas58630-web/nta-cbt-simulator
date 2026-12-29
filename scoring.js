/**
 * js/scoring.js
 * Exact NTA evaluation engine supporting:
 * - MCQ & Numerical Value questions
 * - Editable marking scheme (+correct / -incorrect / unattempted)
 * - Toggleable negative marking for Numerical questions
 * - NTA status evaluation rule: 'answered' and 'answered_marked' ARE evaluated;
 *   'marked' (without saving), 'not_answered', and 'not_visited' are NOT evaluated
 * - NEET optional Section B limit logic (only first N attempted questions in Section B per subject count)
 */
(function (global) {
  'use strict';

  const NTACBT = (global.NTACBT = global.NTACBT || {});

  function isNumericMatch(userVal, correctVal, tolerance = 0) {
    const uStr = String(userVal ?? '').trim();
    const cStr = String(correctVal ?? '').trim();
    if (uStr === '' || cStr === '') return false;
    const uNum = Number(uStr);
    const cNum = Number(cStr);
    if (Number.isNaN(uNum) || Number.isNaN(cNum)) {
      return uStr.toLowerCase() === cStr.toLowerCase();
    }
    const tol = Math.max(0.0001, Math.abs(Number(tolerance) || 0));
    return Math.abs(uNum - cNum) <= tol;
  }

  function getQuestionMarking(test, question) {
    const correct = Number(test.marking?.correct ?? 4);
    const incorrectBase = Math.abs(Number(test.marking?.incorrect ?? 1));
    const unattempted = Number(test.marking?.unattempted ?? 0);

    const isNumerical = question.type === 'Numerical';
    const negativeApplies = isNumerical ? Boolean(test.numericalNegative) : true;
    const incorrect = negativeApplies ? -incorrectBase : 0;

    return { correct, incorrect, unattempted, negativeApplies };
  }

  function computeTestMaxMarks(test) {
    const questions = test.questions || [];
    const correctMark = Number(test.marking?.correct ?? 4);
    const useSectionB = Boolean(test.enableSectionLogic);
    const limitB = Math.max(0, Number(test.sectionBLimit ?? 10));

    if (!useSectionB || limitB === 0) {
      return questions.length * correctMark;
    }

    const subjects = NTACBT.getTestSubjects(test);
    let maxCount = 0;
    subjects.forEach((subj) => {
      const qs = questions.filter((q) => q.subject === subj);
      const secA = qs.filter((q) => (q.section || 'A') !== 'B');
      const secB = qs.filter((q) => q.section === 'B');
      maxCount += secA.length + Math.min(secB.length, limitB);
    });
    return maxCount * correctMark;
  }

  /**
   * Computes counts of the 5 official NTA palette statuses.
   * Optionally filtered by subject name.
   */
  function getStatusCounts(questions, responses, subjectFilter = null) {
    const counts = {
      total: 0,
      not_visited: 0,
      not_answered: 0,
      answered: 0,
      marked: 0,
      answered_marked: 0
    };

    (questions || []).forEach((q) => {
      if (subjectFilter && q.subject !== subjectFilter) return;
      counts.total++;
      const r = responses[q.id];
      const st = r?.status || 'not_visited';
      if (counts[st] !== undefined) counts[st]++;
      else counts.not_visited++;
    });

    return counts;
  }

  /**
   * Evaluates a completed exam session and returns a complete result object.
   */
  function evaluateSession(test, session, options = {}) {
    const questions = test.questions || [];
    const subjects = NTACBT.getTestSubjects(test);
    const responses = session.responses || {};
    const timeSpentMap = session.timeSpent || {};
    const useSectionB = Boolean(test.enableSectionLogic);
    const limitB = Math.max(0, Number(test.sectionBLimit ?? 10));

    const evaluatedQuestions = [];
    const sectionBAttemptCount = {};

    let totalScore = 0;
    let totalCorrect = 0;
    let totalIncorrect = 0;
    let totalUnattempted = 0;
    let totalAttempted = 0;

    const subjectStatsMap = {};
    subjects.forEach((s) => {
      subjectStatsMap[s] = {
        subject: s,
        total: 0,
        maxMarks: 0,
        score: 0,
        attempted: 0,
        correct: 0,
        incorrect: 0,
        unattempted: 0,
        timeSpent: 0,
        secACount: 0,
        secBCount: 0,
        secBIgnored: 0
      };
    });

    questions.forEach((q, idx) => {
      const subj = q.subject || subjects[0] || 'General';
      if (!subjectStatsMap[subj]) {
        subjectStatsMap[subj] = {
          subject: subj,
          total: 0,
          maxMarks: 0,
          score: 0,
          attempted: 0,
          correct: 0,
          incorrect: 0,
          unattempted: 0,
          timeSpent: 0,
          secACount: 0,
          secBCount: 0,
          secBIgnored: 0
        };
      }

      const stObj = subjectStatsMap[subj];
      const marking = getQuestionMarking(test, q);
      const r = responses[q.id] || { status: 'not_visited', savedAnswer: null };
      const paletteStatus = r.status || 'not_visited';
      const savedAnswer = r.savedAnswer;
      const isEvaluatableStatus =
        (paletteStatus === 'answered' || paletteStatus === 'answered_marked') &&
        savedAnswer !== null &&
        savedAnswer !== undefined &&
        String(savedAnswer).trim() !== '';

      const qTime = Math.max(0, Math.round(Number(timeSpentMap[q.id] || 0)));
      const isSecB = useSectionB && q.section === 'B';

      stObj.total++;
      stObj.timeSpent += qTime;
      if (isSecB) stObj.secBCount++;
      else stObj.secACount++;

      let outcome = 'unattempted'; // 'correct' | 'incorrect' | 'unattempted'
      let marksAwarded = marking.unattempted;
      let ignoredBySectionCap = false;

      if (isEvaluatableStatus) {
        if (isSecB && limitB > 0) {
          sectionBAttemptCount[subj] = (sectionBAttemptCount[subj] || 0) + 1;
          if (sectionBAttemptCount[subj] > limitB) {
            ignoredBySectionCap = true;
            stObj.secBIgnored++;
          }
        }

        if (!ignoredBySectionCap) {
          totalAttempted++;
          stObj.attempted++;
          const correctMatch =
            q.type === 'Numerical'
              ? isNumericMatch(savedAnswer, q.correctAnswer, q.tolerance)
              : String(savedAnswer).trim().toUpperCase() === String(q.correctAnswer).trim().toUpperCase();

          if (correctMatch) {
            outcome = 'correct';
            marksAwarded = marking.correct;
            totalCorrect++;
            stObj.correct++;
          } else {
            outcome = 'incorrect';
            marksAwarded = marking.incorrect;
            totalIncorrect++;
            stObj.incorrect++;
          }
        } else {
          totalUnattempted++;
          stObj.unattempted++;
          marksAwarded = 0;
        }
      } else {
        totalUnattempted++;
        stObj.unattempted++;
        marksAwarded = marking.unattempted;
      }

      totalScore += marksAwarded;
      stObj.score += marksAwarded;

      evaluatedQuestions.push({
        index: idx + 1,
        id: q.id,
        subject: subj,
        section: q.section || 'A',
        type: q.type,
        text: q.text,
        options: q.options || ['', '', '', ''],
        image: q.image || '',
        explanation: q.explanation || '',
        correctAnswer: q.correctAnswer,
        tolerance: q.tolerance || 0,
        userAnswer: isEvaluatableStatus ? String(savedAnswer) : '',
        paletteStatus,
        outcome,
        marksAwarded,
        maxQuestionMarks: marking.correct,
        negativeApplies: marking.negativeApplies,
        timeSpent: qTime,
        ignoredBySectionCap
      });
    });

    const correctMark = Number(test.marking?.correct ?? 4);
    const subjectBreakdown = Object.values(subjectStatsMap).map((s) => {
      const countable = useSectionB && limitB > 0
        ? s.secACount + Math.min(s.secBCount, limitB)
        : s.total;
      const maxMarks = countable * correctMark;
      const accuracy = s.attempted > 0 ? (s.correct / s.attempted) * 100 : 0;
      return Object.assign({}, s, { maxMarks, accuracy: Number(accuracy.toFixed(1)) });
    });

    const maxMarks = subjectBreakdown.reduce((sum, s) => sum + s.maxMarks, 0);
    const overallAccuracy = totalAttempted > 0 ? (totalCorrect / totalAttempted) * 100 : 0;
    const scorePercent = maxMarks > 0 ? (totalScore / maxMarks) * 100 : 0;

    const allottedSeconds = Math.max(60, Number(test.durationMinutes || 60) * 60);
    const remainingSeconds = Math.max(0, Math.floor(Number(session.remainingSeconds || 0)));
    const totalTimeTaken = Math.min(allottedSeconds, Math.max(0, allottedSeconds - remainingSeconds));

    return {
      id: NTACBT.uid('res'),
      testId: test.id,
      testTitle: test.title,
      mode: test.mode,
      candidateName: session.candidateName || 'Candidate',
      username: session.username || NTACBT.auth?.getCurrentUser?.()?.username || 'guest',
      rollNo: session.rollNo || '260310482910',
      submittedAt: Date.now(),
      autoSubmitted: Boolean(options.autoSubmitted),
      marking: NTACBT.deepClone(test.marking || { correct: 4, incorrect: 1, unattempted: 0 }),
      numericalNegative: Boolean(test.numericalNegative),
      enableSectionLogic: useSectionB,
      sectionBLimit: limitB,
      summary: {
        totalQuestions: questions.length,
        totalScore,
        maxMarks,
        scorePercent: Number(scorePercent.toFixed(1)),
        attempted: totalAttempted,
        unattempted: totalUnattempted,
        correct: totalCorrect,
        incorrect: totalIncorrect,
        accuracy: Number(overallAccuracy.toFixed(1)),
        totalTimeTaken,
        allottedSeconds,
        avgTimePerAttempt: totalAttempted > 0 ? Math.round(totalTimeTaken / totalAttempted) : 0
      },
      subjectBreakdown,
      questions: evaluatedQuestions
    };
  }

  NTACBT.scoring = {
    isNumericMatch,
    getQuestionMarking,
    computeTestMaxMarks,
    getStatusCounts,
    evaluateSession
  };
})(window);
