/* lookair failcheck data check (mirrors test/puzzle/answer_test.js) */
var assert = require("assert");
var pzpr = require("../pzprjs/dist/js/pzpr.js");

var testdata = {};
global.ui = {
	debug: {
		addDebugData: function(pid, data) {
			testdata[pid] = data;
			testdata[pid].fullfile = data.failcheck[data.failcheck.length - 1][1];
		}
	}
};
require("../pzprjs/test/script/lookair.js");

var puzzle = new pzpr.Puzzle();
puzzle.setConfig("forceallcell", true);
testdata.lookair.failcheck.forEach(function(testcase) {
	var idx = testdata.lookair.failcheck.indexOf(testcase);
	var puzzle = new pzpr.Puzzle();
	puzzle.setConfig("forceallcell", true);
	puzzle.open(testcase[1]);
	var failcode = puzzle.check(true);
	var failcodePassive = puzzle.check(false);
	assert.equal(failcode[0], testcase[0]);
	assert.equal(!!failcode[0], !!failcodePassive[0]);
	if (testcase.length > 2 && "undecided" in testcase[2]) {
		assert.equal(failcode.undecided, testcase[2].undecided);
	}
	assert.notEqual(failcode.gettext("en"), pzpr.failcodes.en.invalid);
	console.log("lookair failcheck[" + idx + "]: " + testcase[0] + " OK");
});
console.log("ALL lookair failchecks passed");
