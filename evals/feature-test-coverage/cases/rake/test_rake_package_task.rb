# frozen_string_literal: true
require File.expand_path("../helper", __FILE__)
require "rake/packagetask"

class TestRakePackageTask < Rake::TestCase # :nodoc:

  def test_initialize
    touch "install.rb"
    touch "a.c"
    touch "b.c"
    mkdir "CVS"
    touch "a.rb~"

    pkg = Rake::PackageTask.new("pkgr", "1.2.3") { |p|
      p.package_files << "install.rb"
      p.package_files.include "*.c"
      p.package_files.exclude(/\bCVS\b/)
      p.package_files.exclude(/~$/)
      p.package_dir = "pkg"
      p.need_tar = true
      p.need_tar_gz = true
      p.need_tar_bz2 = true
      p.need_tar_xz = true
      p.need_zip = true
    }

    assert pkg.package_dir
    assert pkg.package_files
    assert pkg.name
    assert pkg.version
  end

  def test_initialize_no_version
    Rake::PackageTask.new "pkgr"
  rescue RuntimeError => e
    assert e
  end

  def test_initialize_noversion
    pkg = Rake::PackageTask.new "pkgr", :noversion

    assert pkg.package_dir
    assert pkg.name
  end

  def test_clone
    pkg = Rake::PackageTask.new("x", :noversion)
    p2 = pkg.clone
    pkg.package_files << "y"
    p2.package_files << "x"
    assert pkg.package_files
    assert p2.package_files
  end

  def test_package_name
    pkg = Rake::PackageTask.new "a", "1"

    assert pkg.package_name
  end

  def test_package_name_noversion
    pkg = Rake::PackageTask.new "a", :noversion

    assert pkg.package_name
  end

  def test_without_parent_dir
    pkg = Rake::PackageTask.new("foo", :noversion)

    assert pkg.working_dir
    assert pkg.target_dir

    pkg.without_parent_dir = true

    assert pkg.working_dir
    assert pkg.target_dir
  end

end
